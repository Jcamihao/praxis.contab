import type { DadosNota, Pedido } from '../../src/emissao/dominio/pedido';

export const ESCRITORIO_ID = 'escritorio-1';
export const CLIENTE_ID = 'cliente-1';
export const CNPJ_PRESTADOR = '11111111000111';
// Chave no padrao do XSD (50 posicoes): 9+14+22+4+1.
export const CHAVE_ACESSO_TESTE = `${'0'.repeat(45)}ABCD9`;

export function dadosNotaTeste(): DadosNota {
  return {
    prestador: { cnpj: CNPJ_PRESTADOR, municipio: 4113700, simples: 'MEI' },
    servico: {
      codigoNacional: '010101',
      descricao: 'Servico de teste',
      valor: '100.00',
    },
    competencia: '2026-12-20',
  };
}

export function pedidoTeste(sobrescrito: Partial<Pedido> = {}): Pedido {
  return {
    id: 'pedido-1',
    escritorioId: ESCRITORIO_ID,
    clienteId: CLIENTE_ID,
    chaveIdempotencia: 'chave-1',
    hashCorpo: 'hash:teste',
    estado: 'PENDENTE',
    serie: '1',
    numeroDps: 1,
    dados: dadosNotaTeste(),
    tentativas: 0,
    tentativasLocais: 0,
    proximaTentativaEm: null,
    bloqueadoAte: null,
    chaveAcesso: null,
    motivos: [],
    criadoEm: new Date('2026-12-22T12:00:00Z'),
    cancelamento: null,
    ...sobrescrito,
  };
}
