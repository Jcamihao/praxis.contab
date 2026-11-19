export const VALIDADE_VERSAO_MS = 5 * 60 * 1000;

// Um valor com validade. Usado para a versão da calculadora (5 min).
export class CacheComValidade<V> {
  private entrada?: { valor: V; expiraEm: number };

  constructor(
    private readonly validadeMs: number,
    private readonly agora: () => number,
  ) {}

  async obter(buscar: () => Promise<V>): Promise<V> {
    if (this.entrada && this.entrada.expiraEm > this.agora()) {
      return this.entrada.valor;
    }
    const valor = await buscar();
    this.entrada = { valor, expiraEm: this.agora() + this.validadeMs };
    return valor;
  }
}
