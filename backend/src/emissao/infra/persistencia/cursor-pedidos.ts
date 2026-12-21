import { CursorInvalido } from '../../dominio/erros';
import type { ResumoPedido } from '../../dominio/pedido';
import type { PaginaPedidos } from '../../dominio/portas/repositorio-pedidos';

export type PosicaoCursor = { criadoEm: Date; id: string };

// Cursor opaco: base64url de "<criadoEm em ms>|<id>". A lista e (criadoEm, id) decrescente.
const FORMATO = /^(\d{1,15})\|([A-Za-z0-9_-]{1,64})$/;

export function codificarCursor(posicao: PosicaoCursor): string {
  const texto = `${posicao.criadoEm.getTime()}|${posicao.id}`;
  return Buffer.from(texto, 'utf8').toString('base64url');
}

// Valida ao ler: cursor adulterado ou de outra forma vira CursorInvalido (400), nunca 500.
export function decodificarCursor(cursor: string): PosicaoCursor {
  const partes = FORMATO.exec(
    Buffer.from(cursor, 'base64url').toString('utf8'),
  );
  if (partes === null) throw new CursorInvalido();
  return { criadoEm: new Date(Number(partes[1])), id: partes[2] };
}

// Recebe limite + 1 linhas: a extra so prova que ha pagina seguinte.
export function paginar(linhas: ResumoPedido[], limite: number): PaginaPedidos {
  const itens = linhas.slice(0, limite);
  const ultimo = itens[itens.length - 1];
  const temMais = linhas.length > limite && ultimo !== undefined;
  return {
    itens,
    proximoCursor: temMais ? codificarCursor(ultimo) : null,
  };
}
