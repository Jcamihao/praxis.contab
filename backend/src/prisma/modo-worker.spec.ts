import { randomUUID } from 'crypto';
import { PrismaClient } from '@prisma/client';
import { PrismaService } from './prisma.service';
import { TenantPrismaService } from './tenant-prisma.service';

jest.setTimeout(20000);

// Modo worker: SELECT de pedidos de todos os escritorios, so dentro de comModoWorker, sem escrita nova.
// Mesmo padrao de src/prisma/rls.spec.ts: sem banco ou sem variavel, o teste FALHA.
function variavelObrigatoria(nome: string): string {
  const valor = process.env[nome];
  if (!valor) {
    throw new Error(
      `${nome} ausente: suba o banco e exporte o .env (ver backend/README.md, "Testes de RLS")`,
    );
  }
  return valor;
}

const URL_APP = variavelObrigatoria('DATABASE_URL');
const URL_OWNER = variavelObrigatoria('DATABASE_URL_OWNER');

const app = new PrismaService();
// Uma so conexao: prova que o setting nao sobrevive a transacao na mesma conexao do pool.
const appUmaConexao = new PrismaService({ datasourceUrl: umaConexao(URL_APP) });
const owner = new PrismaClient({ datasourceUrl: URL_OWNER });
const tenantApp = new TenantPrismaService(app);
const tenantOwner = new TenantPrismaService(owner);

type Escritorio = { id: string; clienteId: string; pedidoId: string };

function umaConexao(url: string): string {
  const destino = new URL(url);
  destino.searchParams.set('connection_limit', '1');
  return destino.toString();
}

async function criarEscritorio(): Promise<Escritorio> {
  const id = randomUUID();
  const clienteId = randomUUID();
  const pedidoId = randomUUID();
  await tenantOwner.comEscritorio(id, async (tx) => {
    await tx.escritorio.create({
      data: { id, nome: `Escritorio ${id.slice(0, 8)}` },
    });
    await tx.emissaoPedido.create({
      data: pedidoPara(id, clienteId, pedidoId),
    });
  });
  return { id, clienteId, pedidoId };
}

function pedidoPara(escritorioId: string, clienteId: string, id: string) {
  return {
    id,
    escritorioId,
    clienteId,
    chaveIdempotencia: randomUUID(),
    hashCorpo: '0'.repeat(64),
    estado: 'PENDENTE',
    serie: '1',
    numeroDps: 1n,
    dados: {},
  };
}

async function apagarEscritorio(f: Escritorio): Promise<void> {
  await tenantOwner.comEscritorio(f.id, async (tx) => {
    await tx.emissaoPedido.deleteMany();
    await tx.escritorio.deleteMany();
  });
}

describe('comModoWorker: leitura de todos os escritorios, so SELECT (praxis_app)', () => {
  let A: Escritorio;
  let B: Escritorio;

  beforeAll(async () => {
    A = await criarEscritorio();
    B = await criarEscritorio();
  });

  afterAll(async () => {
    if (A) await apagarEscritorio(A);
    if (B) await apagarEscritorio(B);
    await app.$disconnect();
    await appUmaConexao.$disconnect();
    await owner.$disconnect();
  });

  it('dentro de comModoWorker, SELECT enxerga pedidos de dois escritorios', async () => {
    const ids = await tenantApp.comModoWorker(async (tx) =>
      (
        await tx.emissaoPedido.findMany({
          where: { id: { in: [A.pedidoId, B.pedidoId] } },
        })
      ).map((p) => p.escritorioId),
    );
    expect(new Set(ids)).toEqual(new Set([A.id, B.id]));
  });

  it('fora de comModoWorker, sem contexto de escritorio, nao enxerga nenhum', async () => {
    expect(
      await app.emissaoPedido.count({
        where: { id: { in: [A.pedidoId, B.pedidoId] } },
      }),
    ).toBe(0);
  });

  it('com contexto de escritorio A (comEscritorio), so enxerga A', async () => {
    const ids = await tenantApp.comEscritorio(A.id, async (tx) =>
      (
        await tx.emissaoPedido.findMany({
          where: { id: { in: [A.pedidoId, B.pedidoId] } },
        })
      ).map((p) => p.escritorioId),
    );
    expect(new Set(ids)).toEqual(new Set([A.id]));
  });

  it('em modo worker, UPDATE de pedido de B afeta 0 linhas', async () => {
    const { count } = await tenantApp.comModoWorker((tx) =>
      tx.emissaoPedido.updateMany({
        where: { id: B.pedidoId },
        data: { estado: 'CANCELADA' },
      }),
    );
    expect(count).toBe(0);
  });

  it('em modo worker, INSERT em escritorio B e recusado', async () => {
    await expect(
      tenantApp.comModoWorker((tx) =>
        tx.emissaoPedido.create({
          data: pedidoPara(B.id, B.clienteId, randomUUID()),
        }),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it('em modo worker, DELETE e negado ao praxis_app', async () => {
    await expect(
      tenantApp.comModoWorker((tx) => tx.emissaoPedido.deleteMany()),
    ).rejects.toThrow(/permission denied/i);
  });

  it('o setting nao vaza: na mesma conexao, depois do comModoWorker, nao enxerga nada', async () => {
    await appUmaConexao.$queryRaw`SELECT 1`;
    const dentro = await new TenantPrismaService(appUmaConexao).comModoWorker(
      (tx) => tx.emissaoPedido.count({ where: { id: A.pedidoId } }),
    );
    expect(dentro).toBe(1);

    const depois = await appUmaConexao.emissaoPedido.count({
      where: { id: { in: [A.pedidoId, B.pedidoId] } },
    });
    expect(depois).toBe(0);
    const [{ valor }] = await appUmaConexao.$queryRaw<
      { valor: string | null }[]
    >`
      SELECT current_setting('app.modo_worker', true) AS valor`;
    expect(valor === null || valor === '').toBe(true);
  });
});
