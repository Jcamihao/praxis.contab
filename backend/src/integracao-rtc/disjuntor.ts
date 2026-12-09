import { RtcIndisponivelError } from './erros';
import type { Calculadora } from './tipos';

/** Isola falhas transitórias sem confundir erro fiscal com indisponibilidade. */
export class DisjuntorRtc {
  private falhas = 0;
  private abertoAte = 0;
  private sondando = false;
  private geracao = 0;

  constructor(
    private readonly calculadora: Calculadora,
    private readonly agora: () => number = Date.now,
    private readonly limite = 3,
    private readonly esperaMs = 30_000,
  ) {}

  async executar<T>(acao: () => Promise<T>): Promise<T> {
    const teste = this.abertoAte > 0;
    if (teste && (this.agora() < this.abertoAte || this.sondando)) {
      throw new RtcIndisponivelError(this.calculadora);
    }
    if (teste) this.sondando = true;
    const geracao = this.geracao;
    try {
      const resultado = await acao();
      if (geracao === this.geracao) {
        this.falhas = 0;
        this.abertoAte = 0;
      }
      return resultado;
    } catch (erro) {
      if (erro instanceof RtcIndisponivelError && geracao === this.geracao) {
        this.falhas++;
        if (teste || this.falhas >= this.limite) {
          this.abertoAte = this.agora() + this.esperaMs;
          this.geracao++;
        }
      } else {
        // HTTP 4xx ou resposta inválida significa que o serviço respondeu.
        if (geracao === this.geracao) {
          this.falhas = 0;
          this.abertoAte = 0;
        }
      }
      throw erro;
    } finally {
      if (teste) this.sondando = false;
    }
  }
}
