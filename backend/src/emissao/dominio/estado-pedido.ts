import { TransicaoInvalida } from './erros';

export type EstadoPedido =
  | 'PENDENTE'
  | 'ENVIANDO'
  | 'AUTORIZADA'
  | 'REJEITADA'
  | 'INCERTA'
  | 'CANCELANDO'
  | 'CANCELADA';

// REJEITADA e CANCELADA nao tem saida.
const TRANSICOES: Record<EstadoPedido, readonly EstadoPedido[]> = {
  PENDENTE: ['ENVIANDO', 'REJEITADA'],
  ENVIANDO: ['AUTORIZADA', 'REJEITADA', 'INCERTA'],
  INCERTA: ['AUTORIZADA', 'PENDENTE'],
  AUTORIZADA: ['CANCELANDO'],
  CANCELANDO: ['CANCELADA'],
  REJEITADA: [],
  CANCELADA: [],
};

export function podeTransitar(de: EstadoPedido, para: EstadoPedido): boolean {
  return TRANSICOES[de].includes(para);
}

export function exigirTransicao(de: EstadoPedido, para: EstadoPedido): void {
  if (!podeTransitar(de, para)) throw new TransicaoInvalida();
}
