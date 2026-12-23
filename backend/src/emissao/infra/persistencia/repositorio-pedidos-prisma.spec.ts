import {
  BancoEmissaoReal,
  type EscritorioReal,
} from '../../../../test/apoio/banco-real-emissao';
import {
  dadosNotaTeste,
  CHAVE_ACESSO_TESTE,
} from '../../../../test/apoio/pedido-teste';
import { DadosPedidoCorrompidos, TransicaoInvalida } from '../../dominio/erros';
import type { Pedido } from '../../dominio/pedido';
import { RepositorioPedidosPrisma } from './repositorio-pedidos-prisma';
import type { Prisma } from '@prisma/client';
import { PrismaService, TenantPrismaService } from '../../../prisma';

jest.setTimeout(60000);

const LEASE_MS = 120_000;
const AGORA = new Date('2026-12-21T12:00:00.000Z');
const MAIS = (ms: number) => new Date(AGORA.getTime() + ms);

const banco = new BancoEmissaoReal();
const escritorios: EscritorioReal[] = [];

async function novoEscritorio(): Promise<EscritorioReal> {
  const e = await banco.criarEscritorio();
  escritorios.push(e);
  return e;
}

function repo(): RepositorioPedidosPrisma {
  return new RepositorioPedidosPrisma(banco.tenantApp, LEASE_MS);
}

function novoPedido(e: EscritorioReal, chave: string, clienteId = e.clienteId) {
  return {
    escritorioId: e.id,
    clienteId,
    chaveIdempotencia: chave,
    hashCorpo: 'hash:teste',
    dados: dadosNotaTeste(),
    serie: '1',
  };
}

async function lerPedido(e: EscritorioReal, id: string): Promise<Pedido> {
  const pedido = await repo().obter(e.id, id);
  if (pedido === null) throw new Error('pedido de teste sumiu');
  return pedido;
}

async function contarDocumentos(
  e: EscritorioReal,
  pedidoId: string,
): Promise<number> {
  return banco.tenantApp.comEscritorio(e.id, (tx) =>
    tx.emissaoDocumento.count({ where: { pedidoId } }),
  );
}

afterAll(async () => {
  for (const e of escritorios) await banco.apagarEscritorio(e);
  await banco.desconectar();
});

describe('criarComNumero: idempotencia e numeracao', () => {
  it('20 chamadas em paralelo com a MESMA chave geram 1 pedido e 1 numero', async () => {
    const e = await novoEscritorio();
    const resultados = await Promise.all(
      Array.from({ length: 20 }, () =>
        repo().criarComNumero(novoPedido(e, 'mesma-chave')),
      ),
    );
    expect(new Set(resultados.map((r) => r.pedido.id)).size).toBe(1);
    expect(resultados.filter((r) => r.criado)).toHaveLength(1);
    expect(resultados.filter((r) => !r.criado)).toHaveLength(19);
    const proximo = await repo().criarComNumero(novoPedido(e, 'outra-chave'));
    expect(proximo.pedido.numeroDps).toBe(2);
  });

  it('20 chamadas em paralelo com chaves diferentes geram numeros 1..20 sem repeticao nem buraco', async () => {
    const e = await novoEscritorio();
    const resultados = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        repo().criarComNumero(novoPedido(e, `chave-${i}`)),
      ),
    );
    expect(resultados.every((r) => r.criado)).toBe(true);
    const numeros = resultados
      .map((r) => r.pedido.numeroDps)
      .sort((a, b) => a - b);
    expect(numeros).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it('corrida real de unicidade: o numero desfeito nao vaza e o proximo recebe o seguinte', async () => {
    const e = await novoEscritorio();
    const primeiro = await repo().criarComNumero(novoPedido(e, 'vencedora'));
    expect(primeiro.pedido.numeroDps).toBe(1);

    const corrida = new RepositorioComCorridaForcada(banco.tenantApp, LEASE_MS);
    const perdedor = await corrida.criarComNumero(novoPedido(e, 'vencedora'));
    expect(perdedor.criado).toBe(false);
    expect(perdedor.pedido.id).toBe(primeiro.pedido.id);

    const seguinte = await repo().criarComNumero(novoPedido(e, 'nova'));
    expect(seguinte.pedido.numeroDps).toBe(2);
  });

  it('numero commitado nunca reaparece mesmo se o pedido for rejeitado', async () => {
    const e = await novoEscritorio();
    const primeiro = await repo().criarComNumero(novoPedido(e, 'rejeitada'));
    await repo().transitar(e.id, primeiro.pedido.id, 'PENDENTE', 'REJEITADA', {
      motivos: ['DPS_INVALIDA'],
    });
    const depois = await repo().criarComNumero(novoPedido(e, 'depois'));
    expect(depois.pedido.numeroDps).toBe(2);
  });
});

describe('transitar e reagendar: condicionais ao estado', () => {
  it('10 transicoes PENDENTE->ENVIANDO em paralelo: exatamente 1 true e o patch fica', async () => {
    const e = await novoEscritorio();
    const id = await banco.criarPedido(e);
    const resultados = await Promise.all(
      Array.from({ length: 10 }, () =>
        repo().transitar(e.id, id, 'PENDENTE', 'ENVIANDO', {
          tentativas: 1,
          bloqueadoAte: MAIS(300_000),
        }),
      ),
    );
    expect(resultados.filter(Boolean)).toHaveLength(1);
    const pedido = await lerPedido(e, id);
    expect(pedido.estado).toBe('ENVIANDO');
    expect(pedido.tentativas).toBe(1);
    expect(pedido.bloqueadoAte).toEqual(MAIS(300_000));
  });

  it('transicao proibida lanca TransicaoInvalida sem tocar o banco', async () => {
    const e = await novoEscritorio();
    const id = await banco.criarPedido(e);
    const espiao = jest.spyOn(banco.tenantApp, 'comEscritorio');
    await expect(
      repo().transitar(e.id, id, 'PENDENTE', 'AUTORIZADA'),
    ).rejects.toBeInstanceOf(TransicaoInvalida);
    expect(espiao).not.toHaveBeenCalled();
    espiao.mockRestore();
    expect((await lerPedido(e, id)).estado).toBe('PENDENTE');
  });

  it('AUTORIZADA com xmlAutorizado grava 1 documento XML na mesma transacao', async () => {
    const e = await novoEscritorio();
    const id = await banco.criarPedido(e, { estado: 'ENVIANDO' });
    await expect(
      repo().transitar(e.id, id, 'ENVIANDO', 'AUTORIZADA', {
        chaveAcesso: 'chave-1',
        xmlAutorizado: '<nfse/>',
      }),
    ).resolves.toBe(true);
    expect(await contarDocumentos(e, id)).toBe(1);
    const documento = await banco.tenantApp.comEscritorio(e.id, (tx) =>
      tx.emissaoDocumento.findFirstOrThrow({ where: { pedidoId: id } }),
    );
    expect(documento.tipo).toBe('XML');
    expect(Buffer.from(documento.conteudo).toString('utf8')).toBe('<nfse/>');
  });

  it('transicao que perdeu a corrida nao grava documento', async () => {
    const e = await novoEscritorio();
    const id = await banco.criarPedido(e, { estado: 'ENVIANDO' });
    const resultados = await Promise.all([
      repo().transitar(e.id, id, 'ENVIANDO', 'AUTORIZADA', {
        xmlAutorizado: '<a/>',
      }),
      repo().transitar(e.id, id, 'ENVIANDO', 'AUTORIZADA', {
        xmlAutorizado: '<b/>',
      }),
    ]);
    expect(resultados.filter(Boolean)).toHaveLength(1);
    expect(await contarDocumentos(e, id)).toBe(1);
  });

  it('reagendar so grava no estado esperado', async () => {
    const e = await novoEscritorio();
    const id = await banco.criarPedido(e);
    await expect(
      repo().reagendar(e.id, id, 'ENVIANDO', { tentativasLocais: 1 }),
    ).resolves.toBe(false);
    await expect(
      repo().reagendar(e.id, id, 'PENDENTE', {
        tentativasLocais: 1,
        proximaTentativaEm: MAIS(60_000),
      }),
    ).resolves.toBe(true);
    const pedido = await lerPedido(e, id);
    expect(pedido.tentativasLocais).toBe(1);
    expect(pedido.estado).toBe('PENDENTE');
  });
});

describe('isolamento por escritorio (RLS e filtro explicito)', () => {
  it('obter, obterPorChave e transitar de outro escritorio nao enxergam nem alteram', async () => {
    const a = await novoEscritorio();
    const b = await novoEscritorio();
    const chave = 'chave-de-a';
    const id = (await repo().criarComNumero(novoPedido(a, chave))).pedido.id;

    expect(await repo().obter(b.id, id)).toBeNull();
    expect(await repo().obterPorChave(b.id, chave)).toBeNull();
    await expect(
      repo().transitar(b.id, id, 'PENDENTE', 'ENVIANDO'),
    ).resolves.toBe(false);
    expect((await lerPedido(a, id)).estado).toBe('PENDENTE');
  });
});

describe('reivindicarProximo: lease e SKIP LOCKED', () => {
  beforeEach(async () => {
    await banco.drenarElegiveis();
  });

  it('dois pedidos de escritorios diferentes: duas chamadas em paralelo devolvem pedidos diferentes', async () => {
    const a = await novoEscritorio();
    const b = await novoEscritorio();
    const pa = await banco.criarPedido(a);
    const pb = await banco.criarPedido(b);
    const [r1, r2] = await Promise.all([
      repo().reivindicarProximo(AGORA),
      repo().reivindicarProximo(AGORA),
    ]);
    expect(r1).not.toBeNull();
    expect(r2).not.toBeNull();
    expect(new Set([r1?.pedidoId, r2?.pedidoId])).toEqual(new Set([pa, pb]));
  });

  it('com um so pedido, duas chamadas em paralelo: so uma recebe', async () => {
    const a = await novoEscritorio();
    await banco.criarPedido(a);
    const resultados = await Promise.all([
      repo().reivindicarProximo(AGORA),
      repo().reivindicarProximo(AGORA),
    ]);
    expect(resultados.filter((r) => r !== null)).toHaveLength(1);
  });

  it('apos o lease expirar o pedido volta a ser elegivel', async () => {
    const a = await novoEscritorio();
    const id = await banco.criarPedido(a);
    expect((await repo().reivindicarProximo(AGORA))?.pedidoId).toBe(id);
    expect(await repo().reivindicarProximo(MAIS(60_000))).toBeNull();
    expect(
      (await repo().reivindicarProximo(MAIS(LEASE_MS + 1)))?.pedidoId,
    ).toBe(id);
  });

  it('reagendar libera o lease: o pedido volta no backoff, sem esperar o lease expirar', async () => {
    const a = await novoEscritorio();
    const id = await banco.criarPedido(a);
    expect((await repo().reivindicarProximo(AGORA))?.pedidoId).toBe(id);
    await repo().reagendar(a.id, id, 'PENDENTE', {
      tentativasLocais: 1,
      proximaTentativaEm: MAIS(10_000),
    });
    expect(await repo().reivindicarProximo(MAIS(5_000))).toBeNull();
    expect((await repo().reivindicarProximo(MAIS(10_001)))?.pedidoId).toBe(id);
  });

  it('PENDENTE com proximaTentativaEm futuro nao e reivindicado', async () => {
    const a = await novoEscritorio();
    await banco.criarPedido(a, { proximaTentativaEm: MAIS(3_600_000) });
    expect(await repo().reivindicarProximo(AGORA)).toBeNull();
  });

  it('ENVIANDO com bloqueadoAte expirado e reivindicado', async () => {
    const a = await novoEscritorio();
    const id = await banco.criarPedido(a, {
      estado: 'ENVIANDO',
      bloqueadoAte: MAIS(-1000),
    });
    expect((await repo().reivindicarProximo(AGORA))?.pedidoId).toBe(id);
  });

  it('ENVIANDO com bloqueadoAte ainda valido nao e reivindicado', async () => {
    const a = await novoEscritorio();
    await banco.criarPedido(a, {
      estado: 'ENVIANDO',
      bloqueadoAte: MAIS(1000),
    });
    expect(await repo().reivindicarProximo(AGORA)).toBeNull();
  });

  it('pedido travado por outra transacao e pulado sem esperar (SKIP LOCKED)', async () => {
    const a = await novoEscritorio();
    const id = await banco.criarPedido(a);
    let soltar: () => void = () => undefined;
    const segurar = new Promise<void>((resolve) => {
      soltar = resolve;
    });
    let travou: () => void = () => undefined;
    const travado = new Promise<void>((resolve) => {
      travou = resolve;
    });
    const travando = banco.tenantOwner.comEscritorio(a.id, async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "EmissaoPedido" WHERE "id" = ${id} FOR UPDATE`;
      travou();
      await segurar;
    });
    await travado;
    let relogioLimite: ReturnType<typeof setTimeout> | undefined;
    const limite = new Promise<string>((resolve) => {
      relogioLimite = setTimeout(() => resolve('TRAVOU'), 3000);
    });
    try {
      const resultado = await Promise.race([
        repo().reivindicarProximo(AGORA),
        limite,
      ]);
      expect(resultado).toBeNull();
    } finally {
      clearTimeout(relogioLimite);
      soltar();
      await travando;
    }
  });

  it('sem pedidos elegiveis devolve null', async () => {
    expect(await repo().reivindicarProximo(AGORA)).toBeNull();
  });

  it('a reivindicacao devolve so escritorioId e pedidoId', async () => {
    const a = await novoEscritorio();
    await banco.criarPedido(a);
    const r = await repo().reivindicarProximo(AGORA);
    expect(Object.keys(r ?? {}).sort()).toEqual(['escritorioId', 'pedidoId']);
  });

  it('depois da reivindicacao, a conexao nao fica com contexto de escritorio nem de modo worker', async () => {
    const a = await novoEscritorio();
    const id = await banco.criarPedido(a);
    const umaConexao = new PrismaService({ datasourceUrl: umaConexaoUrl() });
    try {
      const r = await new RepositorioPedidosPrisma(
        new TenantPrismaService(umaConexao),
        LEASE_MS,
      ).reivindicarProximo(AGORA);
      expect(r?.pedidoId).toBe(id);
      expect(await umaConexao.emissaoPedido.count({ where: { id } })).toBe(0);
      const [{ escritorio, modo }] = await umaConexao.$queryRaw<
        { escritorio: string | null; modo: string | null }[]
      >`
        SELECT current_setting('app.current_escritorio_id', true) AS escritorio,
               current_setting('app.modo_worker', true) AS modo`;
      expect([escritorio, modo].every((v) => v === null || v === '')).toBe(
        true,
      );
    } finally {
      await umaConexao.$disconnect();
    }
  });
});

describe('cancelamento: coluna, documento e reivindicacao', () => {
  const REGISTRADO = {
    chaveIdempotencia: 'cancelamento-1',
    hashCorpo: 'hash:cancelamento',
    motivoCodigo: '2' as const,
    justificativa: 'Servico nao prestado, pedido retirado pelo tomador',
  };

  beforeEach(async () => {
    await banco.drenarElegiveis();
  });

  it('transitar para CANCELANDO grava o cancelamento; obter devolve igual', async () => {
    const e = await novoEscritorio();
    const id = await banco.criarPedido(e, {
      estado: 'AUTORIZADA',
      chaveAcesso: CHAVE_ACESSO_TESTE,
    });

    const ok = await repo().transitar(e.id, id, 'AUTORIZADA', 'CANCELANDO', {
      cancelamento: REGISTRADO,
    });

    expect(ok).toBe(true);
    expect((await lerPedido(e, id)).cancelamento).toEqual(REGISTRADO);
  });

  it('CANCELANDO sem cancelamento nunca e reivindicado; com cancelamento sim', async () => {
    const e = await novoEscritorio();
    const semRegistro = await banco.criarPedido(e, {
      estado: 'CANCELANDO',
      chaveAcesso: CHAVE_ACESSO_TESTE,
    });

    expect(await repo().reivindicarProximo(AGORA)).toBeNull();

    const comRegistro = await banco.criarPedido(e, {
      estado: 'CANCELANDO',
      chaveAcesso: CHAVE_ACESSO_TESTE,
      cancelamento: REGISTRADO,
    });

    expect((await repo().reivindicarProximo(AGORA))?.pedidoId).toBe(
      comRegistro,
    );
    expect(semRegistro).not.toBe(comRegistro);
  });

  it('xmlEvento vira documento EVENTO_CANCELAMENTO na transicao CANCELADA', async () => {
    const e = await novoEscritorio();
    const id = await banco.criarPedido(e, {
      estado: 'CANCELANDO',
      chaveAcesso: CHAVE_ACESSO_TESTE,
      cancelamento: REGISTRADO,
    });

    const ok = await repo().transitar(e.id, id, 'CANCELANDO', 'CANCELADA', {
      xmlEvento: '<evento>cancelamento</evento>',
      motivos: [],
    });

    expect(ok).toBe(true);
    const tipos = await banco.tenantApp.comEscritorio(e.id, (tx) =>
      tx.emissaoDocumento.findMany({
        where: { pedidoId: id },
        select: { tipo: true, conteudo: true },
      }),
    );
    expect(tipos).toHaveLength(1);
    expect(tipos[0].tipo).toBe('EVENTO_CANCELAMENTO');
    expect(Buffer.from(tipos[0].conteudo).toString('utf8')).toBe(
      '<evento>cancelamento</evento>',
    );
  });

  it('cancelamento com forma invalida no banco e tratado como dado corrompido', async () => {
    const e = await novoEscritorio();
    const id = await banco.criarPedido(e, {
      estado: 'CANCELANDO',
      cancelamento: { chaveIdempotencia: 'so-isso' },
    });

    await expect(lerPedido(e, id)).rejects.toBeInstanceOf(
      DadosPedidoCorrompidos,
    );
  });
});

function umaConexaoUrl(): string {
  const url = new URL(process.env.DATABASE_URL ?? '');
  url.searchParams.set('connection_limit', '1');
  return url.toString();
}

// Forca a corrida: a primeira leitura antes da transacao "nao ve" o pedido vencedor.
class RepositorioComCorridaForcada extends RepositorioPedidosPrisma {
  private puladaUmaVez = false;

  protected override async buscarPorChaveNaTransacao(
    tx: Prisma.TransactionClient,
    escritorioId: string,
    chaveIdempotencia: string,
  ): Promise<Pedido | null> {
    if (!this.puladaUmaVez) {
      this.puladaUmaVez = true;
      return null;
    }
    return super.buscarPorChaveNaTransacao(tx, escritorioId, chaveIdempotencia);
  }
}
