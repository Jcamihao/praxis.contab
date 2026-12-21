import { NumeroDpsInvalido, SerieInvalida } from '../erros';

// Faixas do XSD: TSNumDPS = [1-9][0-9]{0,14}; TSSerieDPS = [0-9]{1,4}|[0-8][0-9]{4}.
const NUMERO_MAXIMO = 999999999999999;
const PADRAO_SERIE = /^(\d{1,4}|[0-8]\d{4})$/;

export class NumeroDps {
  private constructor(readonly valor: number) {
    Object.freeze(this);
  }

  static de(valor: number): NumeroDps {
    if (!Number.isSafeInteger(valor) || valor < 1 || valor > NUMERO_MAXIMO) {
      throw new NumeroDpsInvalido();
    }
    return new NumeroDps(valor);
  }
}

export class Serie {
  private constructor(readonly valor: string) {
    Object.freeze(this);
  }

  static de(valor: string): Serie {
    if (!PADRAO_SERIE.test(valor)) throw new SerieInvalida();
    return new Serie(valor);
  }
}
