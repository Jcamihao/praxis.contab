import {
  exigirTransicao,
  podeTransitar,
  type EstadoPedido,
} from './estado-pedido';
import { TransicaoInvalida } from './erros';

const ESTADOS: EstadoPedido[] = [
  'PENDENTE',
  'ENVIANDO',
  'AUTORIZADA',
  'REJEITADA',
  'INCERTA',
  'CANCELANDO',
  'CANCELADA',
];

const PERMITIDAS: [EstadoPedido, EstadoPedido][] = [
  ['PENDENTE', 'ENVIANDO'],
  ['PENDENTE', 'REJEITADA'],
  ['ENVIANDO', 'AUTORIZADA'],
  ['ENVIANDO', 'REJEITADA'],
  ['ENVIANDO', 'INCERTA'],
  ['INCERTA', 'AUTORIZADA'],
  ['INCERTA', 'PENDENTE'],
  ['AUTORIZADA', 'CANCELANDO'],
  ['CANCELANDO', 'CANCELADA'],
  ['CANCELANDO', 'AUTORIZADA'],
];

const TODAS: [EstadoPedido, EstadoPedido][] = ESTADOS.flatMap((de) =>
  ESTADOS.map((para): [EstadoPedido, EstadoPedido] => [de, para]),
);

const PROIBIDAS = TODAS.filter(
  ([de, para]) => !PERMITIDAS.some(([d, p]) => d === de && p === para),
);

describe('transicoes do pedido', () => {
  it('a tabela cobre as 49 combinacoes de estado', () => {
    expect(PERMITIDAS.length + PROIBIDAS.length).toBe(49);
  });

  it.each(PERMITIDAS)('%s -> %s e permitida', (de, para) => {
    expect(podeTransitar(de, para)).toBe(true);
    expect(() => exigirTransicao(de, para)).not.toThrow();
  });

  it.each(PROIBIDAS)('%s -> %s e proibida', (de, para) => {
    expect(podeTransitar(de, para)).toBe(false);
    expect(() => exigirTransicao(de, para)).toThrow(TransicaoInvalida);
  });

  it('erro de transicao leva o codigo TRANSICAO_INVALIDA', () => {
    let erro: unknown;
    try {
      exigirTransicao('REJEITADA', 'PENDENTE');
    } catch (capturado) {
      erro = capturado;
    }
    expect(erro).toBeInstanceOf(TransicaoInvalida);
    expect((erro as TransicaoInvalida).codigo).toBe('TRANSICAO_INVALIDA');
  });
});
