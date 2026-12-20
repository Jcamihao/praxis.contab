import { FalhaSefinIndisponivel } from './classificador-erros';

// Disjuntor proprio da Sefin, no padrao do disjuntor do RTC, sem importar dele.
// Conta so FalhaSefinIndisponivel (5xx, timeout, resposta ilegivel); 429 e recusa nao contam.
export class DisjuntorSefin {
  private falhas = 0;
  private abertoAte = 0;
  private sondando = false;

  constructor(
    private readonly agora: () => number = Date.now,
    private readonly limite = 3,
    private readonly esperaMs = 30_000,
  ) {}

  async executar<T>(acao: () => Promise<T>): Promise<T> {
    const aberto = this.abertoAte > 0;
    const sonda = aberto && this.agora() >= this.abertoAte;
    if (aberto && (!sonda || this.sondando)) throw new FalhaSefinIndisponivel();
    if (sonda) this.sondando = true;
    try {
      const resultado = await acao();
      this.fechar();
      return resultado;
    } catch (erro) {
      if (erro instanceof FalhaSefinIndisponivel) this.registrarFalha(sonda);
      throw erro;
    } finally {
      if (sonda) this.sondando = false;
    }
  }

  private fechar(): void {
    this.falhas = 0;
    this.abertoAte = 0;
  }

  private registrarFalha(eraSonda: boolean): void {
    this.falhas++;
    if (eraSonda || this.falhas >= this.limite) {
      this.abertoAte = this.agora() + this.esperaMs;
    }
  }
}
