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

// Resultados de validação de classificação (6 h). Tudo é descartado quando a versão da calculadora muda.
export const VALIDADE_CLASSIFICACAO_MS = 6 * 60 * 60 * 1000;
// Teto de entradas: valores vindos de XML não confiável não podem encher a memória entre trocas de versão.
export const MAX_ENTRADAS_CLASSIFICACAO = 10_000;

export class CacheClassificacao {
  private versao?: string;
  private readonly entradas = new Map<
    string,
    { valido: boolean; expiraEm: number }
  >();

  constructor(
    private readonly validadeMs: number,
    private readonly agora: () => number,
    private readonly maxEntradas = MAX_ENTRADAS_CLASSIFICACAO,
  ) {}

  // undefined: não está em cache (ou expirou). Versão diferente da guardada zera o cache.
  ler(chave: string, versao: string): boolean | undefined {
    this.trocarVersao(versao);
    const entrada = this.entradas.get(chave);
    if (!entrada) return undefined;
    if (entrada.expiraEm <= this.agora()) {
      this.entradas.delete(chave);
      return undefined;
    }
    return entrada.valido;
  }

  gravar(chave: string, versao: string, valido: boolean): void {
    this.trocarVersao(versao);
    // Cheio: descarta a mais antiga (o Map guarda a ordem de inserção).
    this.entradas.delete(chave);
    if (this.entradas.size >= this.maxEntradas) {
      const maisAntiga = this.entradas.keys().next();
      if (!maisAntiga.done) this.entradas.delete(maisAntiga.value);
    }
    this.entradas.set(chave, {
      valido,
      expiraEm: this.agora() + this.validadeMs,
    });
  }

  private trocarVersao(versao: string): void {
    if (versao !== this.versao) {
      this.entradas.clear();
      this.versao = versao;
    }
  }
}
