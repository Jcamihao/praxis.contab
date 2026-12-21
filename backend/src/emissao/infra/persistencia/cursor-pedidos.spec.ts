import { CursorInvalido } from '../../dominio/erros';
import type { ResumoPedido } from '../../dominio/pedido';
import { codificarCursor, decodificarCursor, paginar } from './cursor-pedidos';

const DATA = new Date('2026-12-20T13:00:00.123Z');

function resumo(id: string, criadoEm: Date = DATA): ResumoPedido {
  return {
    id,
    clienteId: 'cliente-1',
    estado: 'PENDENTE',
    serie: '1',
    numeroDps: 1,
    chaveAcesso: null,
    motivos: [],
    criadoEm,
    atualizadoEm: criadoEm,
  };
}

describe('cursor de pedidos', () => {
  it('ida e volta devolve a mesma posicao', () => {
    const posicao = { criadoEm: DATA, id: 'pedido-1' };

    expect(decodificarCursor(codificarCursor(posicao))).toEqual(posicao);
  });

  it('o cursor nao mostra o id nem a data em claro', () => {
    const cursor = codificarCursor({ criadoEm: DATA, id: 'pedido-1' });

    expect(cursor).not.toContain('pedido-1');
    expect(cursor).not.toContain('2026');
  });

  it.each([
    ['vazio', ''],
    ['texto que nao e o formato', Buffer.from('oi').toString('base64url')],
    [
      'data com digitos demais',
      Buffer.from('1234567890123456|pedido-1').toString('base64url'),
    ],
    [
      'id com caractere proibido',
      Buffer.from('1766235600123|ped;ido').toString('base64url'),
    ],
    ['lixo', '!!!###'],
  ])('cursor adulterado (%s) lanca CursorInvalido', (_nome, cursor) => {
    expect(() => decodificarCursor(cursor)).toThrow(CursorInvalido);
  });

  it('paginar corta no limite e so devolve cursor quando ha mais itens', () => {
    const linhas = [resumo('p3'), resumo('p2'), resumo('p1')];

    const primeira = paginar(linhas, 2);
    expect(primeira.itens.map((i) => i.id)).toEqual(['p3', 'p2']);
    expect(primeira.proximoCursor).not.toBeNull();

    const ultima = paginar(linhas, 3);
    expect(ultima.itens).toHaveLength(3);
    expect(ultima.proximoCursor).toBeNull();
  });
});
