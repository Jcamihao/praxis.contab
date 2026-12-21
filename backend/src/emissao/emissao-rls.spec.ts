import { randomBytes, randomUUID } from 'crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaService, TenantPrismaService } from '../prisma';

jest.setTimeout(20000);

// Isolamento por escritorio nas tabelas do modulo emissao. Mesmo banco e mesmo padrao de src/prisma/rls.spec.ts.
// Sem banco ou sem variavel: o teste FALHA (nada de skip silencioso).
function variavelObrigatoria(nome: string): string {
  const valor = process.env[nome];
  if (!valor) {
    throw new Error(
      `${nome} ausente: suba o banco e exporte o .env (ver backend/README.md, "Testes de RLS")`,
    );
  }
  return valor;
}

variavelObrigatoria('DATABASE_URL');
const URL_OWNER = variavelObrigatoria('DATABASE_URL_OWNER');

const app = new PrismaService();
const owner = new PrismaClient({ datasourceUrl: URL_OWNER });
const tenantApp = new TenantPrismaService(app);
const tenantOwner = new TenantPrismaService(owner);

type Fixture = { id: string; clienteId: string; pedidoId: string };

const cnpj = () => String(Math.floor(Math.random() * 1e14)).padStart(14, '0');

// Leitura, atualizacao e exclusao por tabela. Cada uma recebe o escritorio do contexto.
type Operacoes = {
  ler: (tx: Prisma.TransactionClient) => Promise<string[]>;
  atualizar: (
    tx: Prisma.TransactionClient,
    alvo: Fixture,
  ) => Promise<{ count: number }>;
  apagar: (tx: Prisma.TransactionClient) => Promise<unknown>;
  inserirNoOutro: (
    tx: Prisma.TransactionClient,
    outro: Fixture,
  ) => Promise<unknown>;
};

const OPERACOES: Record<string, Operacoes> = {
  EmissaoCertificado: {
    ler: async (tx) =>
      (await tx.emissaoCertificado.findMany()).map((r) => r.escritorioId),
    atualizar: (tx, alvo) =>
      tx.emissaoCertificado.updateMany({
        where: { clienteId: alvo.clienteId },
        data: { titular: 'invasao' },
      }),
    apagar: (tx) => tx.emissaoCertificado.deleteMany(),
    inserirNoOutro: (tx, outro) =>
      tx.emissaoCertificado.createMany({
        data: [certificadoPara(outro.id)],
      }),
  },
  EmissaoSequencia: {
    ler: async (tx) =>
      (await tx.emissaoSequencia.findMany()).map((r) => r.escritorioId),
    atualizar: (tx, alvo) =>
      tx.emissaoSequencia.updateMany({
        where: { clienteId: alvo.clienteId },
        data: { ultimoNumero: 999n },
      }),
    apagar: (tx) => tx.emissaoSequencia.deleteMany(),
    inserirNoOutro: (tx, outro) =>
      tx.emissaoSequencia.createMany({
        data: [
          { escritorioId: outro.id, clienteId: outro.clienteId, serie: '1' },
        ],
      }),
  },
  EmissaoPedido: {
    ler: async (tx) =>
      (await tx.emissaoPedido.findMany()).map((r) => r.escritorioId),
    atualizar: (tx, alvo) =>
      tx.emissaoPedido.updateMany({
        where: { id: alvo.pedidoId },
        data: { estado: 'CANCELADA' },
      }),
    apagar: (tx) => tx.emissaoPedido.deleteMany(),
    inserirNoOutro: (tx, outro) =>
      tx.emissaoPedido.createMany({ data: [pedidoPara(outro)] }),
  },
  EmissaoDocumento: {
    ler: async (tx) =>
      (await tx.emissaoDocumento.findMany()).map((r) => r.escritorioId),
    atualizar: (tx, alvo) =>
      tx.emissaoDocumento.updateMany({
        where: { pedidoId: alvo.pedidoId },
        data: { tipo: 'PDF' },
      }),
    apagar: (tx) => tx.emissaoDocumento.deleteMany(),
    inserirNoOutro: (tx, outro) =>
      tx.emissaoDocumento.createMany({
        data: [
          {
            escritorioId: outro.id,
            pedidoId: outro.pedidoId,
            tipo: 'XML',
            conteudo: Buffer.from('<nfse/>'),
          },
        ],
      }),
  },
};

const TABELAS = Object.keys(OPERACOES);
// Sem GRANT de UPDATE: documento emitido nunca muda.
const TABELAS_IMUTAVEIS = ['EmissaoDocumento'];

function certificadoPara(escritorioId: string) {
  return {
    escritorioId,
    clienteId: randomUUID(),
    cnpj: cnpj(),
    titular: 'Titular de teste',
    validoDe: new Date('2026-01-01'),
    validoAte: new Date('2030-01-01'),
    impressaoDigital: 'digital-de-teste',
    idChave: 'chave-de-teste',
    dekCifrada: randomBytes(48),
    iv: randomBytes(12),
    tag: randomBytes(16),
    segredoCifrado: randomBytes(64),
  };
}

function pedidoPara(f: Fixture) {
  return {
    id: randomUUID(),
    escritorioId: f.id,
    clienteId: f.clienteId,
    chaveIdempotencia: randomUUID(),
    hashCorpo: '0'.repeat(64),
    estado: 'PENDENTE',
    serie: '1',
    numeroDps: 1n,
    dados: {},
  };
}

// Cria uma linha de cada tabela do modulo, como praxis_owner, dentro do contexto do proprio escritorio.
async function criarEscritorio(): Promise<Fixture> {
  const id = randomUUID();
  const clienteId = randomUUID();
  const pedido = pedidoPara({ id, clienteId, pedidoId: '' });
  await tenantOwner.comEscritorio(id, async (tx) => {
    await tx.escritorio.create({
      data: { id, nome: `Escritorio ${id.slice(0, 8)}` },
    });
    await tx.emissaoCertificado.create({ data: certificadoPara(id) });
    await tx.emissaoSequencia.create({
      data: { escritorioId: id, clienteId, serie: '1', ultimoNumero: 1n },
    });
    await tx.emissaoPedido.create({ data: pedido });
    await tx.emissaoDocumento.create({
      data: {
        escritorioId: id,
        pedidoId: pedido.id,
        tipo: 'XML',
        conteudo: Buffer.from('<nfse/>'),
      },
    });
  });
  return { id, clienteId, pedidoId: pedido.id };
}

async function apagarEscritorio(f: Fixture) {
  await tenantOwner.comEscritorio(f.id, async (tx) => {
    await tx.emissaoDocumento.deleteMany();
    await tx.emissaoPedido.deleteMany();
    await tx.emissaoSequencia.deleteMany();
    await tx.emissaoCertificado.deleteMany();
    await tx.escritorio.deleteMany();
  });
}

describe('RLS por escritorio nas tabelas do modulo emissao (praxis_app)', () => {
  let A: Fixture;
  let B: Fixture;

  beforeAll(async () => {
    A = await criarEscritorio();
    B = await criarEscritorio();
  });

  afterAll(async () => {
    if (A) await apagarEscritorio(A);
    if (B) await apagarEscritorio(B);
    await app.$disconnect();
    await owner.$disconnect();
  });

  it.each(TABELAS)(
    '%s: com contexto de A, le so linhas de A',
    async (tabela) => {
      const ids = await tenantApp.comEscritorio(A.id, (tx) =>
        OPERACOES[tabela].ler(tx),
      );
      expect(ids.length).toBeGreaterThan(0);
      expect(new Set(ids)).toEqual(new Set([A.id]));
    },
  );

  it.each(TABELAS)(
    '%s: sem contexto, praxis_app ve zero linhas',
    async (tabela) => {
      expect(await OPERACOES[tabela].ler(app)).toEqual([]);
    },
  );

  it.each(TABELAS)(
    '%s: UPDATE com contexto de A nao atinge linha de B',
    async (tabela) => {
      const tentativa = tenantApp.comEscritorio(A.id, (tx) =>
        OPERACOES[tabela].atualizar(tx, B),
      );
      if (TABELAS_IMUTAVEIS.includes(tabela)) {
        await expect(tentativa).rejects.toThrow(/permission denied/i);
        return;
      }
      expect((await tentativa).count).toBe(0);
    },
  );

  it.each(TABELAS)(
    '%s: DELETE e negado ao praxis_app (permission denied)',
    async (tabela) => {
      await expect(
        tenantApp.comEscritorio(A.id, (tx) => OPERACOES[tabela].apagar(tx)),
      ).rejects.toThrow(/permission denied/i);
    },
  );

  it.each(TABELAS)(
    '%s: INSERT com escritorioId de B e recusado pelo WITH CHECK',
    async (tabela) => {
      await expect(
        tenantApp.comEscritorio(A.id, (tx) =>
          OPERACOES[tabela].inserirNoOutro(tx, B),
        ),
      ).rejects.toThrow(/row-level security/i);
    },
  );

  it('catalogo: RLS ENABLE + FORCE e policy com USING e WITH CHECK explicitos nas 4 tabelas', async () => {
    const tabelas = await owner.$queryRaw<
      { tabela: string; ativo: boolean; forcado: boolean }[]
    >`
      SELECT c.relname::text AS tabela, c.relrowsecurity AS ativo, c.relforcerowsecurity AS forcado
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
        AND c.relname IN (${Prisma.join(TABELAS)})`;
    expect(tabelas.map((t) => t.tabela).sort()).toEqual([...TABELAS].sort());
    for (const t of tabelas) {
      expect({ ...t }).toEqual({
        tabela: t.tabela,
        ativo: true,
        forcado: true,
      });
    }

    const politicas = await owner.$queryRaw<
      { tabela: string; usando: string | null; check: string | null }[]
    >`
      SELECT tablename::text AS tabela, qual AS usando, with_check AS check
      FROM pg_policies
      WHERE schemaname = 'public' AND policyname = 'escritorio_proprio'
        AND tablename IN (${Prisma.join(TABELAS)})`;
    expect(politicas.map((p) => p.tabela).sort()).toEqual([...TABELAS].sort());
    for (const p of politicas) {
      expect(p.usando).toContain('app.current_escritorio_id');
      expect(p.check).toContain('app.current_escritorio_id');
    }
  });

  it('modo_worker_leitura: so SELECT, so em EmissaoPedido, sem WITH CHECK', async () => {
    const politicas = await owner.$queryRaw<
      {
        tabela: string;
        comando: string;
        permissiva: string;
        check: string | null;
      }[]
    >`
      SELECT tablename::text AS tabela, cmd::text AS comando,
             permissive::text AS permissiva, with_check AS check
      FROM pg_policies
      WHERE schemaname = 'public' AND policyname = 'modo_worker_leitura'`;
    expect(politicas).toEqual([
      {
        tabela: 'EmissaoPedido',
        comando: 'SELECT',
        permissiva: 'PERMISSIVE',
        check: null,
      },
    ]);
  });
});
