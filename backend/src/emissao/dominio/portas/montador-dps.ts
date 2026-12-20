import type { DadosDps } from '../dps';

// Monta o XML da DPS sem Signature. Dados invalidos lancam DpsInvalida.
export interface MontadorDps {
  montar(dados: DadosDps): string;
}
