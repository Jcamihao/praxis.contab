import type { Prisma } from '@prisma/client';
import type { TenantPrismaService } from '../../../prisma';
import type { EstadoPedido } from '../../dominio/estado-pedido';
import type { ResumoPedido } from '../../dominio/pedido';
import type {
  FiltroListagemPedidos,
  PaginaPedidos,
} from '../../dominio/portas/repositorio-pedidos';
import {
  decodificarCursor,
  paginar,
  type PosicaoCursor,
} from './cursor-pedidos';

// So os campos do resumo saem do banco: dados, XML e certificado nao entram nesta leitura.
const CAMPOS_RESUMO = {
  id: true,
  clienteId: true,
  estado: true,
  serie: true,
  numeroDps: true,
  chaveAcesso: true,
  motivos: true,
  criadoEm: true,
  atualizadoEm: true,
} as const;

type LinhaResumo = Prisma.EmissaoPedidoGetPayload<{
  select: typeof CAMPOS_RESUMO;
}>;

export class LeituraPedidosPrisma {
  constructor(private readonly tenant: TenantPrismaService) {}

  obterResumo(
    escritorioId: string,
    pedidoId: string,
  ): Promise<ResumoPedido | null> {
    return this.tenant.comEscritorio(escritorioId, async (tx) => {
      const linha = await tx.emissaoPedido.findFirst({
        where: { id: pedidoId, escritorioId },
        select: CAMPOS_RESUMO,
      });
      return linha === null ? null : paraResumo(linha);
    });
  }

  listar(
    escritorioId: string,
    filtro: FiltroListagemPedidos,
  ): Promise<PaginaPedidos> {
    return this.tenant.comEscritorio(escritorioId, async (tx) => {
      const posicao =
        filtro.cursor === undefined
          ? undefined
          : decodificarCursor(filtro.cursor);
      const linhas = await tx.emissaoPedido.findMany({
        where: {
          escritorioId,
          clienteId: filtro.clienteId,
          ...abaixoDoCursor(posicao),
        },
        select: CAMPOS_RESUMO,
        orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }],
        take: filtro.limite + 1,
      });
      return paginar(linhas.map(paraResumo), filtro.limite);
    });
  }
}

function abaixoDoCursor(
  posicao: PosicaoCursor | undefined,
): Prisma.EmissaoPedidoWhereInput {
  if (posicao === undefined) return {};
  return {
    OR: [
      { criadoEm: { lt: posicao.criadoEm } },
      { criadoEm: posicao.criadoEm, id: { lt: posicao.id } },
    ],
  };
}

function paraResumo(linha: LinhaResumo): ResumoPedido {
  return {
    ...linha,
    estado: linha.estado as EstadoPedido,
    numeroDps: Number(linha.numeroDps),
  };
}
