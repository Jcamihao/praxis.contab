import { randomUUID } from 'crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaService, TenantPrismaService } from '../../src/prisma';
import { dadosParaJson } from '../../src/emissao/infra/persistencia/mapeamento-pedido';
import { dadosNotaTeste } from './pedido-teste';

// Banco real para os specs de emissao. Sem variavel = erro (nada de skip silencioso).
// Cada escritorio criado pelo spec e apagado no afterAll (fixtures do proprio teste).
export function variavelObrigatoria(nome: string): string {
  const valor = process.env[nome];
  if (!valor) {
    throw new Error(
      `${nome} ausente: suba o banco e exporte o .env (ver backend/README.md, "Testes de RLS")`,
    );
  }
  return valor;
}

export type EscritorioReal = { id: string; clienteId: string };

export type EstadoInicial = {
  estado?: string;
  proximaTentativaEm?: Date | null;
  bloqueadoAte?: Date | null;
  reivindicadoAte?: Date | null;
  numeroDps?: bigint;
  chaveIdempotencia?: string;
  clienteId?: string;
  chaveAcesso?: string | null;
  cancelamento?: Prisma.InputJsonValue | undefined;
};

export class BancoEmissaoReal {
  readonly app = new PrismaService();
  readonly owner: PrismaClient;
  readonly tenantApp = new TenantPrismaService(this.app);
  readonly tenantOwner: TenantPrismaService;

  constructor() {
    this.owner = new PrismaClient({
      datasourceUrl: variavelObrigatoria('DATABASE_URL_OWNER'),
    });
    this.tenantOwner = new TenantPrismaService(this.owner);
    variavelObrigatoria('DATABASE_URL');
  }

  async criarEscritorio(): Promise<EscritorioReal> {
    const id = randomUUID();
    const clienteId = randomUUID();
    await this.tenantOwner.comEscritorio(id, (tx) =>
      tx.escritorio.create({
        data: { id, nome: `Escritorio ${id.slice(0, 8)}` },
      }),
    );
    return { id, clienteId };
  }

  async criarPedido(
    e: EscritorioReal,
    inicial: EstadoInicial = {},
  ): Promise<string> {
    const id = randomUUID();
    await this.tenantOwner.comEscritorio(e.id, (tx) =>
      tx.emissaoPedido.create({
        data: {
          id,
          escritorioId: e.id,
          clienteId: inicial.clienteId ?? e.clienteId,
          chaveIdempotencia: inicial.chaveIdempotencia ?? randomUUID(),
          hashCorpo: '0'.repeat(64),
          estado: inicial.estado ?? 'PENDENTE',
          serie: '1',
          numeroDps: inicial.numeroDps ?? 1n,
          dados: dadosParaJson(dadosNotaTeste()),
          proximaTentativaEm: inicial.proximaTentativaEm ?? null,
          bloqueadoAte: inicial.bloqueadoAte ?? null,
          reivindicadoAte: inicial.reivindicadoAte ?? null,
          chaveAcesso: inicial.chaveAcesso ?? null,
          cancelamento: inicial.cancelamento,
        },
      }),
    );
    return id;
  }

  // Torna nao elegiveis TODOS os pedidos existentes (lease no futuro distante, inclusive os ja expirados).
  // Usa o modo worker so para listar escritorios; cada escrita volta pelo escritorio.
  async drenarElegiveis(): Promise<void> {
    const escritorios = await this.tenantApp.comModoWorker(async (tx) => [
      ...new Set(
        (
          await tx.emissaoPedido.findMany({ select: { escritorioId: true } })
        ).map((p) => p.escritorioId),
      ),
    ]);
    for (const escritorioId of escritorios) {
      await this.tenantOwner.comEscritorio(escritorioId, (tx) =>
        tx.emissaoPedido.updateMany({
          where: {},
          data: { reivindicadoAte: new Date('2099-01-01T00:00:00Z') },
        }),
      );
    }
  }

  async apagarEscritorio(e: EscritorioReal): Promise<void> {
    await this.tenantOwner.comEscritorio(e.id, async (tx) => {
      await tx.emissaoDocumento.deleteMany();
      await tx.emissaoPedido.deleteMany();
      await tx.emissaoSequencia.deleteMany();
      await tx.escritorio.deleteMany();
    });
  }

  async desconectar(): Promise<void> {
    await this.app.$disconnect();
    await this.owner.$disconnect();
  }
}
