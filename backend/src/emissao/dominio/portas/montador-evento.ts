import type { DadosEventoCancelamento } from '../cancelamento';

// Monta o pedRegEvento (101101) nao assinado. Falha lanca CancelamentoInvalido.
export interface MontadorEventoCancelamento {
  montar(dados: DadosEventoCancelamento): string;
}
