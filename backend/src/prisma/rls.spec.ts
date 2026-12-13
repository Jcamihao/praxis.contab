import { randomUUID } from 'crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaService } from './prisma.service';
import { TenantPrismaService } from './tenant-prisma.service';

jest.setTimeout(20000);

// Teste de isolamento por escritorio. Roda contra o Postgres do docker-compose
// (app/docker-compose.yml, 127.0.0.1:5437), ja migrado como praxis_owner.
// Sem banco ou sem variavel: o teste FALHA (nada de skip silencioso). Ver backend/README.md.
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

// Mesmo banco, mas UMA conexao no pool: o teste de vazamento fica deterministico, porque
// a proxima query cai obrigatoriamente na conexao que acabou de fechar a transacao.
function comUmaConexao(url: string): string {
  const u = new URL(url);
  u.searchParams.set('connection_limit', '1');
  return u.toString();
}

const TODAS_AS_TABELAS = [
  'Escritorio',
  'Usuario',
  'ModuloContratado',
  'Cliente',
  'Conferencia',
  'Documento',
  'ConferenciaItem',
];

// Tabelas do modulo emissao: mesmas garantias (RLS ENABLE+FORCE, policy por escritorio). Isolamento: emissao-rls.spec.ts.
const TABELAS_EMISSAO = [
  'EmissaoCertificado',
  'EmissaoSequencia',
  'EmissaoPedido',
  'EmissaoDocumento',
];
const TABELAS_COM_RLS = [...TODAS_AS_TABELAS, ...TABELAS_EMISSAO];

// Leitura por tabela: devolve o escritorioId de cada linha visivel (Escritorio: o proprio id).
const LEITURA: Record<
  string,
  (tx: Prisma.TransactionClient) => Promise<string[]>
> = {
  Escritorio: async (tx) => (await tx.escritorio.findMany()).map((r) => r.id),
  Usuario: async (tx) =>
    (await tx.usuario.findMany()).map((r) => r.escritorioId),
  ModuloContratado: async (tx) =>
    (await tx.moduloContratado.findMany()).map((r) => r.escritorioId),
  Cliente: async (tx) =>
    (await tx.cliente.findMany()).map((r) => r.escritorioId),
  Conferencia: async (tx) =>
    (await tx.conferencia.findMany()).map((r) => r.escritorioId),
  Documento: async (tx) =>
    (await tx.documento.findMany()).map((r) => r.escritorioId),
  ConferenciaItem: async (tx) =>
    (await tx.conferenciaItem.findMany()).map((r) => r.escritorioId),
};

// Apagar com o papel do app: tem que ser negado em todas as tabelas (sem DELETE).
const APAGAR: Record<
  string,
  (tx: Prisma.TransactionClient) => Promise<unknown>
> = {
  Escritorio: (tx) => tx.escritorio.deleteMany(),
  Usuario: (tx) => tx.usuario.deleteMany(),
  ModuloContratado: (tx) => tx.moduloContratado.deleteMany(),
  Cliente: (tx) => tx.cliente.deleteMany(),
  Conferencia: (tx) => tx.conferencia.deleteMany(),
  Documento: (tx) => tx.documento.deleteMany(),
  ConferenciaItem: (tx) => tx.conferenciaItem.deleteMany(),
};

const app = new PrismaService();
const owner = new PrismaClient({ datasourceUrl: URL_OWNER });
const tenantApp = new TenantPrismaService(app);
const tenantOwner = new TenantPrismaService(owner);
const umaConexao = new PrismaClient({ datasourceUrl: comUmaConexao(URL_APP) });
const tenantUmaConexao = new TenantPrismaService(umaConexao);

type Fixture = {
  id: string;
  email: string;
  clienteId: string;
  conferenciaId: string;
  documentoId: string;
};

const cnpj = () => String(Math.floor(Math.random() * 1e14)).padStart(14, '0');
const chave = () => randomUUID().replace(/-/g, '').padEnd(44, '0');

// Cria um escritorio completo (uma linha de cada tabela) como praxis_owner, dentro do proprio contexto.
async function criarEscritorio(): Promise<Fixture> {
  const id = randomUUID();
  const f: Fixture = {
    id,
    email: `${randomUUID()}@teste.praxis`,
    clienteId: randomUUID(),
    conferenciaId: randomUUID(),
    documentoId: randomUUID(),
  };
  await tenantOwner.comEscritorio(id, async (tx) => {
    await tx.escritorio.create({
      data: { id, nome: `Escritorio ${id.slice(0, 8)}` },
    });
    await tx.usuario.create({
      data: { escritorioId: id, email: f.email, senhaHash: 'hash-de-teste' },
    });
    await tx.moduloContratado.create({
      data: { escritorioId: id, modulo: 'conferencia', ativo: true },
    });
    await tx.cliente.create({
      data: {
        id: f.clienteId,
        escritorioId: id,
        cnpj: cnpj(),
        razaoSocial: 'Cliente de teste',
        crt: 3,
        uf: 'SP',
        codigoUf: 35,
        municipio: 3550308,
      },
    });
    await tx.conferencia.create({
      data: { id: f.conferenciaId, escritorioId: id, versoes: {} },
    });
    await tx.documento.create({
      data: {
        id: f.documentoId,
        escritorioId: id,
        conferenciaId: f.conferenciaId,
        clienteId: f.clienteId,
        tipo: 'NFE',
        nomeArquivo: 'nota-de-teste.xml',
        chaveAcesso: chave(),
        emitenteCnpj: cnpj(),
        status: 'pendente',
        hash: '0'.repeat(64),
        xmlOriginal: '<nfe/>',
        dhFatoGerador: new Date(),
      },
    });
    await tx.conferenciaItem.create({
      data: {
        escritorioId: id,
        conferenciaId: f.conferenciaId,
        documentoId: f.documentoId,
        numero: 1,
        cst: '000',
        cClassTrib: '000001',
        baseCalculo: '100.0000',
        estado: 'ok',
      },
    });
  });
  return f;
}

// Apaga como dono, escritorio por escritorio, na ordem das FKs.
async function apagarEscritorio(f: Fixture) {
  await tenantOwner.comEscritorio(f.id, async (tx) => {
    await tx.conferenciaItem.deleteMany();
    await tx.documento.deleteMany();
    await tx.conferencia.deleteMany();
    await tx.cliente.deleteMany();
    await tx.moduloContratado.deleteMany();
    await tx.usuario.deleteMany();
    await tx.escritorio.deleteMany();
  });
}

describe('RLS por escritorio (praxis_app, sujeito a FORCE RLS)', () => {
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
    await umaConexao.$disconnect();
  });

  describe('isolamento de leitura', () => {
    it('com contexto de A, cada tabela com escritorioId devolve so as linhas de A', async () => {
      for (const tabela of TODAS_AS_TABELAS) {
        const ids = await tenantApp.comEscritorio(A.id, (tx) =>
          LEITURA[tabela](tx),
        );
        expect({ tabela, ids }).toEqual({ tabela, ids: [A.id] });
      }
    });

    it('sem contexto, praxis_app ve zero linhas em todas as tabelas', async () => {
      for (const tabela of TODAS_AS_TABELAS) {
        const ids = await LEITURA[tabela](app);
        expect({ tabela, ids }).toEqual({ tabela, ids: [] });
      }
    });

    it('cliente de B nao aparece no contexto de A, mesmo buscando pelo id dele', async () => {
      const achou = await tenantApp.comEscritorio(A.id, (tx) =>
        tx.cliente.findUnique({ where: { id: B.clienteId } }),
      );
      expect(achou).toBeNull();
    });
  });

  describe('escrita', () => {
    it('WITH CHECK recusa INSERT de Cliente com escritorioId de outro escritorio', async () => {
      await expect(
        tenantApp.comEscritorio(A.id, (tx) =>
          tx.cliente.create({
            data: {
              escritorioId: B.id,
              cnpj: cnpj(),
              razaoSocial: 'Invasao',
              crt: 1,
              uf: 'RJ',
              codigoUf: 33,
              municipio: 3304557,
            },
          }),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    // createMany/updateMany nao usam RETURNING. Com INSERT ... RETURNING, a policy de SELECT
    // (USING) tambem recusa a linha, o que mascara um WITH CHECK ausente ou permissivo.
    // Estes testes isolam o WITH CHECK: a linha de destino (B) existe, as FKs fecham, e so a
    // policy pode barrar.
    it.each([
      [
        'Usuario',
        (tx: Prisma.TransactionClient, B: Fixture) =>
          tx.usuario.createMany({
            data: [
              {
                escritorioId: B.id,
                email: `${randomUUID()}@teste.praxis`,
                senhaHash: 'x',
              },
            ],
          }),
      ],
      [
        'Cliente',
        (tx: Prisma.TransactionClient, B: Fixture) =>
          tx.cliente.createMany({
            data: [
              {
                escritorioId: B.id,
                cnpj: cnpj(),
                razaoSocial: 'Invasao',
                crt: 1,
                uf: 'RJ',
                codigoUf: 33,
                municipio: 3304557,
              },
            ],
          }),
      ],
      [
        'Conferencia',
        (tx: Prisma.TransactionClient, B: Fixture) =>
          tx.conferencia.createMany({
            data: [{ escritorioId: B.id, versoes: {} }],
          }),
      ],
      [
        'Documento',
        (tx: Prisma.TransactionClient, B: Fixture) =>
          tx.documento.createMany({
            data: [
              {
                escritorioId: B.id,
                conferenciaId: B.conferenciaId,
                tipo: 'NFE',
                nomeArquivo: 'nota-de-teste.xml',
                chaveAcesso: chave(),
                emitenteCnpj: cnpj(),
                status: 'pendente',
                hash: '0'.repeat(64),
                xmlOriginal: '<nfe/>',
              },
            ],
          }),
      ],
      [
        'ConferenciaItem',
        (tx: Prisma.TransactionClient, B: Fixture) =>
          tx.conferenciaItem.createMany({
            data: [
              {
                escritorioId: B.id,
                conferenciaId: B.conferenciaId,
                documentoId: B.documentoId,
                numero: 2,
                cst: '000',
                cClassTrib: '000001',
                baseCalculo: '1.0000',
                estado: 'ok',
              },
            ],
          }),
      ],
    ])(
      'WITH CHECK recusa INSERT sem RETURNING em %s com escritorioId de outro escritorio',
      async (_t, fn) => {
        await expect(
          tenantApp.comEscritorio(A.id, (tx) => fn(tx, B)),
        ).rejects.toThrow(/row-level security/i);
      },
    );

    // A linha movida nasce SEM filhos, de proposito: com filhos, o ON UPDATE CASCADE das FKs
    // compostas tenta reescrever os filhos e a policy deles barra o UPDATE, mascarando um
    // WITH CHECK ausente na tabela pai.
    it.each([
      [
        'Conferencia',
        async (tx: Prisma.TransactionClient, A: Fixture, B: Fixture) => {
          const nova = await tx.conferencia.create({
            data: { escritorioId: A.id, versoes: {} },
          });
          return tx.conferencia.updateMany({
            where: { id: nova.id },
            data: { escritorioId: B.id },
          });
        },
      ],
      [
        'Documento',
        async (tx: Prisma.TransactionClient, A: Fixture, B: Fixture) => {
          const novo = await tx.documento.create({
            data: {
              escritorioId: A.id,
              conferenciaId: A.conferenciaId,
              tipo: 'NFE',
              nomeArquivo: 'nota-de-teste.xml',
              chaveAcesso: chave(),
              emitenteCnpj: cnpj(),
              status: 'pendente',
              hash: '0'.repeat(64),
              xmlOriginal: '<nfe/>',
            },
          });
          return tx.documento.updateMany({
            where: { id: novo.id },
            data: { escritorioId: B.id, conferenciaId: B.conferenciaId },
          });
        },
      ],
    ])(
      'WITH CHECK recusa UPDATE que move linha de %s para outro escritorio',
      async (_t, fn) => {
        await expect(
          tenantApp.comEscritorio(A.id, (tx) => fn(tx, A, B)),
        ).rejects.toThrow(/row-level security/i);
      },
    );

    it('UPDATE em linha de outro escritorio afeta zero linhas', async () => {
      const r = await tenantApp.comEscritorio(A.id, (tx) =>
        tx.conferencia.updateMany({
          where: { id: B.conferenciaId },
          data: { status: 'concluida' },
        }),
      );
      expect(r.count).toBe(0);
    });

    it('Documento nao aceita conferencia de outro escritorio (FK composta com escritorioId)', async () => {
      await expect(
        tenantApp.comEscritorio(A.id, (tx) =>
          tx.documento.create({
            data: {
              escritorioId: A.id,
              conferenciaId: B.conferenciaId,
              clienteId: A.clienteId,
              tipo: 'NFE',
              nomeArquivo: 'nota-de-teste.xml',
              chaveAcesso: chave(),
              emitenteCnpj: cnpj(),
              status: 'pendente',
              hash: '0'.repeat(64),
              xmlOriginal: '<nfe/>',
              dhFatoGerador: new Date(),
            },
          }),
        ),
      ).rejects.toThrow(/foreign key/i);
    });
  });

  describe('privilegios do praxis_app', () => {
    it('papel de runtime e praxis_app, sem superuser e sem BYPASSRLS', async () => {
      const [linha] = await app.$queryRaw<
        { usuario: string; super: boolean; bypass: boolean }[]
      >`
        SELECT current_user::text AS usuario, r.rolsuper AS super, r.rolbypassrls AS bypass
        FROM pg_roles r WHERE r.rolname = current_user`;
      expect(linha).toEqual({
        usuario: 'praxis_app',
        super: false,
        bypass: false,
      });
    });

    it('nenhuma tabela do schema public tem privilegio DELETE para praxis_app', async () => {
      const linhas = await app.$queryRaw<{ tabela: string }[]>`
        SELECT c.relname::text AS tabela FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r'
          AND has_table_privilege('praxis_app', c.oid, 'DELETE')`;
      expect(linhas).toEqual([]);
    });

    // TRUNCATE nao passa por RLS: um unico GRANT TRUNCATE esvaziaria a tabela de todos os escritorios.
    // A matriz exata trava qualquer privilegio a mais (TRUNCATE, TRIGGER, REFERENCES, UPDATE etc).
    it('matriz de privilegios do praxis_app e exatamente a prevista, em cada tabela', async () => {
      const esperado: Record<string, string[]> = {
        Escritorio: ['SELECT'],
        Usuario: ['INSERT', 'SELECT'],
        ModuloContratado: ['SELECT'],
        Cliente: ['INSERT', 'SELECT'],
        Conferencia: ['INSERT', 'SELECT', 'UPDATE'],
        Documento: ['INSERT', 'SELECT', 'UPDATE'],
        ConferenciaItem: ['INSERT', 'SELECT'],
        EmissaoCertificado: ['INSERT', 'SELECT', 'UPDATE'],
        EmissaoSequencia: ['INSERT', 'SELECT', 'UPDATE'],
        EmissaoPedido: ['INSERT', 'SELECT', 'UPDATE'],
        EmissaoDocumento: ['INSERT', 'SELECT'],
      };
      const linhas = await app.$queryRaw<{ tabela: string; priv: string }[]>`
        SELECT c.relname::text AS tabela, p.priv
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) AS p(priv)
        WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','S')
          AND has_table_privilege('praxis_app', c.oid, p.priv)`;
      const real: Record<string, string[]> = {};
      for (const l of linhas) (real[l.tabela] ??= []).push(l.priv);
      for (const k of Object.keys(real)) real[k].sort();
      expect(real).toEqual(esperado);
    });

    it.each(TODAS_AS_TABELAS)(
      'DELETE em %s e negado (permission denied)',
      async (tabela) => {
        await expect(
          tenantApp.comEscritorio(A.id, (tx) => APAGAR[tabela](tx)),
        ).rejects.toThrow(/permission denied/i);
      },
    );

    it.each([
      [
        'Cliente',
        (tx: Prisma.TransactionClient) =>
          tx.cliente.updateMany({ data: { razaoSocial: 'x' } }),
      ],
      [
        'ModuloContratado',
        (tx: Prisma.TransactionClient) =>
          tx.moduloContratado.updateMany({ data: { ativo: true } }),
      ],
      [
        'Usuario',
        (tx: Prisma.TransactionClient) =>
          tx.usuario.updateMany({ data: { senhaHash: 'x' } }),
      ],
      [
        'Escritorio',
        (tx: Prisma.TransactionClient) =>
          tx.escritorio.updateMany({ data: { nome: 'x' } }),
      ],
    ])(
      'UPDATE em %s e negado (permission denied), mesmo na propria linha',
      async (_t, fn) => {
        await expect(tenantApp.comEscritorio(A.id, fn)).rejects.toThrow(
          /permission denied/i,
        );
      },
    );
  });

  describe('login (comLogin)', () => {
    it('comLogin(email de A) le so o usuario com aquele e-mail', async () => {
      const usuarios = await tenantApp.comLogin(A.email, (tx) =>
        tx.usuario.findMany(),
      );
      expect(usuarios.map((u) => u.email)).toEqual([A.email]);
    });

    it('comLogin de A nao le o usuario de B', async () => {
      const usuarios = await tenantApp.comLogin(A.email, (tx) =>
        tx.usuario.findMany(),
      );
      expect(usuarios.map((u) => u.email)).not.toContain(B.email);
    });

    it('comLogin com e-mail desconhecido devolve vazio', async () => {
      const usuarios = await tenantApp.comLogin(
        `${randomUUID()}@teste.praxis`,
        (tx) => tx.usuario.findMany(),
      );
      expect(usuarios).toEqual([]);
    });

    it('comLogin so abre Usuario: Cliente continua invisivel', async () => {
      const clientes = await tenantApp.comLogin(A.email, (tx) =>
        tx.cliente.findMany(),
      );
      expect(clientes).toEqual([]);
    });
  });

  describe('vazamento de contexto entre transacoes', () => {
    it('depois de comEscritorio(A) terminar, a mesma conexao do pool nao ve nada', async () => {
      const visivel = await tenantUmaConexao.comEscritorio(A.id, (tx) =>
        tx.cliente.findMany(),
      );
      expect(visivel.map((c) => c.escritorioId)).toEqual([A.id]);

      const [{ v }] = await umaConexao.$queryRaw<{ v: string | null }[]>`
        SELECT current_setting('app.current_escritorio_id', true) AS v`;
      expect(v === null || v === '').toBe(true);
      expect(await umaConexao.cliente.findMany()).toEqual([]);
    });

    it('depois de comLogin(email de A) terminar, a mesma conexao do pool nao le Usuario', async () => {
      const lidos = await tenantUmaConexao.comLogin(A.email, (tx) =>
        tx.usuario.findMany(),
      );
      expect(lidos.map((u) => u.email)).toEqual([A.email]);

      const [{ v }] = await umaConexao.$queryRaw<{ v: string | null }[]>`
        SELECT current_setting('app.login_email', true) AS v`;
      expect(v === null || v === '').toBe(true);
      expect(await umaConexao.usuario.findMany()).toEqual([]);
    });

    it('set_config fora de transacao nao sobrevive a propria query', async () => {
      await umaConexao.$queryRaw`SELECT set_config('app.current_escritorio_id', ${A.id}, true)`;

      const [{ v }] = await umaConexao.$queryRaw<{ v: string | null }[]>`
        SELECT current_setting('app.current_escritorio_id', true) AS v`;
      expect(v === null || v === '').toBe(true);
      expect(await umaConexao.cliente.findMany()).toEqual([]);
    });
  });

  describe('dono sem contexto e catalogo', () => {
    it('praxis_owner (dono da tabela) sem contexto ve zero linhas: FORCE RLS vale para o dono', async () => {
      expect(await owner.cliente.findMany()).toEqual([]);
    });

    it('todas as tabelas com escritorioId tem ENABLE e FORCE RLS', async () => {
      const linhas = await app.$queryRaw<
        { tabela: string; ativo: boolean; forcado: boolean }[]
      >`
        SELECT c.relname::text AS tabela, c.relrowsecurity AS ativo, c.relforcerowsecurity AS forcado
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r'
          AND c.relname IN (${Prisma.join(TABELAS_COM_RLS)})`;
      expect(linhas.map((l) => l.tabela).sort()).toEqual(
        [...TABELAS_COM_RLS].sort(),
      );
      for (const l of linhas) {
        expect({
          tabela: l.tabela,
          ativo: l.ativo,
          forcado: l.forcado,
        }).toEqual({
          tabela: l.tabela,
          ativo: true,
          forcado: true,
        });
      }
    });

    it('toda tabela com escritorioId tem a policy escritorio_proprio', async () => {
      const politicas = await app.$queryRaw<{ tabela: string; nome: string }[]>`
        SELECT tablename::text AS tabela, policyname::text AS nome FROM pg_policies
        WHERE schemaname = 'public' AND policyname = 'escritorio_proprio'`;
      expect(politicas.map((p) => p.tabela).sort()).toEqual(
        [...TABELAS_COM_RLS].sort(),
      );
    });

    it('Documento so tem FK para Conferencia (e Escritorio): nenhuma para Cliente', async () => {
      const alvos = await app.$queryRaw<{ alvo: string }[]>`
        SELECT cf.relname::text AS alvo FROM pg_constraint k
        JOIN pg_class ct ON ct.oid = k.conrelid
        JOIN pg_class cf ON cf.oid = k.confrelid
        WHERE k.contype = 'f' AND ct.relname = 'Documento'`;
      expect(alvos.map((a) => a.alvo).sort()).toEqual([
        'Conferencia',
        'Escritorio',
      ]);
    });

    it('escritorioId invalido e recusado antes de tocar o banco', async () => {
      await expect(
        tenantApp.comEscritorio('nao-e-uuid', (tx) => tx.cliente.findMany()),
      ).rejects.toThrow(/escritorioId invalido/);
    });
  });
});
