import { TransicaoInvalida } from './erros';

export type EstadoPedido =
  | 'PENDENTE'
  | 'ENVIANDO'
  | 'AUTORIZADA'
  | 'REJEITADA'
  | 'INCERTA'
  | 'CANCELANDO'
  | 'CANCELADA';

// REJEITADA e CANCELADA nao tem saida. AUTORIZADA de volta: a Sefin recusou o evento de
// cancelamento e a nota segue valida; o escritorio pode tentar de novo com outro motivo.
const TRANSICOES: Record<EstadoPedido, readonly EstadoPedido[]> = {
  PENDENTE: ['ENVIANDO', 'REJEITADA'],
  ENVIANDO: ['AUTORIZADA', 'REJEITADA', 'INCERTA'],
  INCERTA: ['AUTORIZADA', 'PENDENTE'],
  AUTORIZADA: ['CANCELANDO'],
  CANCELANDO: ['CANCELADA', 'AUTORIZADA'],
  REJEITADA: [],
  CANCELADA: [],
};

export function podeTransitar(de: EstadoPedido, para: EstadoPedido): boolean {
  return TRANSICOES[de].includes(para);
}

export function exigirTransicao(de: EstadoPedido, para: EstadoPedido): void {
  if (!podeTransitar(de, para)) throw new TransicaoInvalida();
}
