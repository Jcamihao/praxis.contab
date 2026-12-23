import { Prisma } from '@prisma/client';
import type { TenantPrismaService } from '../../../prisma';
import type { ReivindicacaoPedido } from '../../dominio/portas/repositorio-pedidos';

// Escritorios listados por consulta em modo worker: limite por rodada, ordem aleatoria.
const LIMITE_ESCRITORIOS = 50;

// Reivindicacao em duas etapas, cada uma numa transacao curta e sem I/O de rede:
// 1) modo worker lista escritorios com trabalho (sem lock, sem escrita);
// 2) por escritorio, FOR UPDATE SKIP LOCKED escolhe um pedido e grava o lease (reivindicadoAte).
export class ReivindicadorPedidosPrisma {
  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly leaseMs: number,
  ) {}

  async reivindicarProximo(agora: Date): Promise<ReivindicacaoPedido | null> {
    const escritorios = await this.escritoriosComTrabalho(agora);
    for (const escritorioId of escritorios) {
      const reivindicado = await this.reivindicarNoEscritorio(
        escritorioId,
        agora,
      );
      if (reivindicado !== null) return reivindicado;
    }
    return null;
  }

  private escritoriosComTrabalho(agora: Date): Promise<string[]> {
    return this.tenant.comModoWorker(async (tx) => {
      const linhas = await tx.$queryRaw<{ escritorioId: string }[]>`
        SELECT "escritorioId" FROM "EmissaoPedido"
        WHERE ${condicaoElegivel(agora)}
        GROUP BY "escritorioId"
        ORDER BY random()
        LIMIT ${LIMITE_ESCRITORIOS}`;
      return linhas.map((linha) => linha.escritorioId);
    });
  }

  private reivindicarNoEscritorio(
    escritorioId: string,
    agora: Date,
  ): Promise<ReivindicacaoPedido | null> {
    return this.tenant.comEscritorio(escritorioId, async (tx) => {
      const [candidato] = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "EmissaoPedido"
        WHERE ${condicaoElegivel(agora)} AND "escritorioId" = ${escritorioId}
        ORDER BY COALESCE("proximaTentativaEm", "criadoEm")
        LIMIT 1
        FOR UPDATE SKIP LOCKED`;
      if (candidato === undefined) return null;
      await tx.emissaoPedido.update({
        where: { id: candidato.id, escritorioId },
        data: { reivindicadoAte: new Date(agora.getTime() + this.leaseMs) },
      });
      return { escritorioId, pedidoId: candidato.id };
    });
  }
}

// Momento vai como texto UTC: a coluna e TIMESTAMP sem fuso e o Prisma grava Date em UTC.
function condicaoElegivel(agora: Date): Prisma.Sql {
  const momento = Prisma.sql`CAST(${agora.toISOString()} AS TIMESTAMP(3))`;
  return Prisma.sql`(
    (("estado" IN ('PENDENTE', 'INCERTA') AND ("proximaTentativaEm" IS NULL OR "proximaTentativaEm" <= ${momento}))
     OR ("estado" = 'CANCELANDO' AND "cancelamento" IS NOT NULL AND ("proximaTentativaEm" IS NULL OR "proximaTentativaEm" <= ${momento}))
     OR ("estado" = 'ENVIANDO' AND "bloqueadoAte" <= ${momento}))
    AND ("reivindicadoAte" IS NULL OR "reivindicadoAte" <= ${momento})
  )`;
}
