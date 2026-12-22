import { randomBytes, randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'http';
import request from 'supertest';
import { AppModule } from '../../app.module';
import { configurarApp } from '../../configurar-app';
import { gerarPfx } from '../../../test/apoio/certificado-teste';
import {
  admin,
  criarEscritorioComCliente,
  desconectarEmissaoDeTeste,
  limparEmissaoDeTeste,
  type ClienteDeTeste,
} from '../../../test/apoio/emissao-apoio';
import { entrar, ORIGEM, type Sessao } from '../../../test/apoio/escritorio';
import { dadosNotaTeste } from '../../../test/apoio/pedido-teste';
import { dadosParaJson } from '../infra/persistencia/mapeamento-pedido';
import { GERADOR_PDF, REPOSITORIO_PEDIDOS } from '../tokens';
import type { RepositorioPedidos } from '../dominio/portas/repositorio-pedidos';

jest.setTimeout(180000);

const SENHA = 'senha-emissao-1';
const CNPJ = '12345678000195';
const TOMADOR_DOCUMENTO = '12345678909';
const TOMADOR_NOME = 'Tomador Confidencial LTDA';

type Ator = { escritorio: ClienteDeTeste; sessao: Sessao };

describe('API de emissao (HTTP)', () => {
  let app: INestApplication;
  let http: Server;
  let chaveAnterior: string | undefined;
  const escritorios: string[] = [];
  const CHAVE_AUTORIZADA = `${'0'.repeat(49)}1`;
  const pdfChamadas: Array<{ xml: string; cancelada: boolean }> = [];

  beforeAll(async () => {
    chaveAnterior = process.env.EMISSAO_CHAVE_MESTRA;
    process.env.EMISSAO_CHAVE_MESTRA = randomBytes(32).toString('base64');
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(GERADOR_PDF)
      .useValue({
        gerar: (xml: string, cancelada: boolean): Promise<Buffer> => {
          pdfChamadas.push({ xml, cancelada });
          return Promise.resolve(Buffer.from('%PDF-teste'));
        },
      })
      .compile();
    app = modulo.createNestApplication();
    configurarApp(app);
    await app.init();
    http = app.getHttpServer() as Server;
  });

  afterAll(async () => {
    for (const escritorioId of escritorios) {
      await admin.emissaoDocumento.deleteMany({ where: { escritorioId } });
      await admin.emissaoPedido.deleteMany({ where: { escritorioId } });
      await admin.emissaoSequencia.deleteMany({ where: { escritorioId } });
    }
    await limparEmissaoDeTeste();
    await desconectarEmissaoDeTeste();
    await app.close();
    if (chaveAnterior === undefined) delete process.env.EMISSAO_CHAVE_MESTRA;
    else process.env.EMISSAO_CHAVE_MESTRA = chaveAnterior;
  });

  async function novoAtor(comCertificado = true): Promise<Ator> {
    const escritorio = await criarEscritorioComCliente(CNPJ);
    escritorios.push(escritorio.id);
    const sessao = await entrar(http, escritorio);
    if (comCertificado)
      await cadastrarCertificado(sessao, escritorio.clienteId);
    return { escritorio, sessao };
  }

  function cadastrarCertificado(sessao: Sessao, clienteId: string) {
    return request(http)
      .post(`/clientes/${clienteId}/certificado`)
      .set('Origin', ORIGEM)
      .set('Cookie', sessao.cookie)
      .set('X-CSRF-Token', sessao.csrf)
      .field('senha', SENHA)
      .attach('arquivo', gerarPfx({ senha: SENHA, cnpj: CNPJ }), {
        filename: 'a1.pfx',
        contentType: 'application/x-pkcs12',
      })
      .expect(201);
  }

  function idDe(res: request.Response): string {
    return (res.body as { pedidoId: string }).pedidoId;
  }

  // Confere so o codigo do contrato: a mensagem e para o usuario e pode mudar.
  function comCodigo(codigo: string) {
    return (res: request.Response) => {
      expect((res.body as { codigo?: string }).codigo).toBe(codigo);
    };
  }

  function corpo(clienteId: string, extra: Record<string, unknown> = {}) {
    const base = dadosNotaTeste();
    return {
      clienteId,
      simples: 'MEI',
      servico: base.servico,
      competencia: base.competencia,
      ...extra,
    };
  }

  function emitir(
    sessao: Sessao,
    corpoDaRequisicao: Record<string, unknown>,
    chave: string | null = 'chave-1',
  ) {
    const req = request(http)
      .post('/emissoes')
      .set('Origin', ORIGEM)
      .set('Cookie', sessao.cookie)
      .set('X-CSRF-Token', sessao.csrf);
    const comChave = chave === null ? req : req.set('Idempotency-Key', chave);
    return comChave.send(corpoDaRequisicao);
  }

  function consultar(sessao: Sessao, caminho: string) {
    return request(http).get(caminho).set('Cookie', sessao.cookie);
  }

  async function contarPedidos(escritorioId: string): Promise<number> {
    return admin.emissaoPedido.count({ where: { escritorioId } });
  }

  it('exige sessao e o modulo emissao', async () => {
    await request(http).get('/emissoes').expect(401);
    const semModulo = await criarEscritorioComCliente(CNPJ, []);
    escritorios.push(semModulo.id);
    const sessao = await entrar(http, semModulo);
    const esperado = {
      codigo: 'MODULO_NAO_CONTRATADO',
      mensagem: 'Módulo não contratado para este escritório.',
    };

    await consultar(sessao, '/emissoes').expect(403, esperado);
    await emitir(sessao, corpo(semModulo.clienteId), 'chave-mod').expect(
      403,
      esperado,
    );
  });

  it('exige CSRF e Origin na emissao', async () => {
    const ator = await novoAtor();
    await request(http)
      .post('/emissoes')
      .set('Cookie', ator.sessao.cookie)
      .set('Origin', ORIGEM)
      .set('Idempotency-Key', 'chave-csrf')
      .send(corpo(ator.escritorio.clienteId))
      .expect(403)
      .expect(comCodigo('CSRF_INVALIDO'));
    await request(http)
      .post('/emissoes')
      .set('Cookie', ator.sessao.cookie)
      .set('X-CSRF-Token', ator.sessao.csrf)
      .set('Idempotency-Key', 'chave-csrf')
      .send(corpo(ator.escritorio.clienteId))
      .expect(403);
    expect(await contarPedidos(ator.escritorio.id)).toBe(0);
  });

  it.each([
    ['ausente', null],
    ['vazia', ''],
    ['com espaco', 'chave com espaco'],
  ])(
    'Idempotency-Key %s: 400 CHAVE_IDEMPOTENCIA_INVALIDA',
    async (_nome, chave) => {
      const ator = await novoAtor();

      await emitir(ator.sessao, corpo(ator.escritorio.clienteId), chave)
        .expect(400)
        .expect(comCodigo('CHAVE_IDEMPOTENCIA_INVALIDA'));
      expect(await contarPedidos(ator.escritorio.id)).toBe(0);
    },
  );

  it('sem chave valida o 400 vem antes do 404 de cliente inexistente', async () => {
    const ator = await novoAtor();

    await emitir(ator.sessao, corpo(randomUUID()), null)
      .expect(400)
      .expect(comCodigo('CHAVE_IDEMPOTENCIA_INVALIDA'));
  });

  it('tomador null e o mesmo que ausente: 202, nunca 500', async () => {
    const ator = await novoAtor();

    await emitir(
      ator.sessao,
      corpo(ator.escritorio.clienteId, { tomador: null }),
      'chave-null',
    ).expect(202);
  });

  it('10 requisicoes paralelas com a mesma chave: um pedido, um numero, todas 202', async () => {
    const ator = await novoAtor();
    const id = ator.escritorio.id;

    const respostas = await Promise.all(
      Array.from({ length: 10 }, () =>
        emitir(ator.sessao, corpo(ator.escritorio.clienteId), 'chave-corrida'),
      ),
    );

    expect(respostas.map((r) => r.status)).toEqual(Array(10).fill(202));
    expect(new Set(respostas.map(idDe)).size).toBe(1);
    expect(
      respostas.filter(
        (r) => !(r.body as { reaproveitado: boolean }).reaproveitado,
      ),
    ).toHaveLength(1);
    expect(await contarPedidos(id)).toBe(1);
    const sequencia = await admin.emissaoSequencia.findFirst({
      where: { escritorioId: id, clienteId: ator.escritorio.clienteId },
    });
    expect(sequencia?.ultimoNumero).toBe(1n);
  });

  it('mesma chave duas vezes: 202 com o mesmo pedido, um pedido e um numero no banco', async () => {
    const ator = await novoAtor();
    const id = ator.escritorio.id;

    const primeira = await emitir(
      ator.sessao,
      corpo(ator.escritorio.clienteId),
      'chave-dup',
    ).expect(202);
    const segunda = await emitir(
      ator.sessao,
      corpo(ator.escritorio.clienteId),
      'chave-dup',
    ).expect(202);

    expect(primeira.body).toEqual({
      pedidoId: expect.any(String) as string,
      estado: 'PENDENTE',
      reaproveitado: false,
    });
    expect(segunda.body).toEqual({
      pedidoId: idDe(primeira),
      estado: 'PENDENTE',
      reaproveitado: true,
    });
    expect(await contarPedidos(id)).toBe(1);
    const sequencia = await admin.emissaoSequencia.findFirst({
      where: { escritorioId: id, clienteId: ator.escritorio.clienteId },
    });
    expect(sequencia?.ultimoNumero).toBe(1n);
  });

  it('mesma chave com corpo diferente: 409 IDEMPOTENCY_KEY_REUTILIZADA', async () => {
    const ator = await novoAtor();
    await emitir(
      ator.sessao,
      corpo(ator.escritorio.clienteId),
      'chave-x',
    ).expect(202);

    await emitir(
      ator.sessao,
      corpo(ator.escritorio.clienteId, { competencia: '2026-12-01' }),
      'chave-x',
    ).expect(409, {
      codigo: 'IDEMPOTENCY_KEY_REUTILIZADA',
      mensagem: 'Chave de idempotência já usada com outro conteúdo.',
    });
    expect(await contarPedidos(ator.escritorio.id)).toBe(1);
  });

  it('certificado vencido: 409 antes de criar pedido e sem consumir numero', async () => {
    const ator = await novoAtor();
    await admin.emissaoCertificado.updateMany({
      where: {
        escritorioId: ator.escritorio.id,
        clienteId: ator.escritorio.clienteId,
      },
      data: { validoAte: new Date('2020-01-01T00:00:00Z') },
    });

    await emitir(ator.sessao, corpo(ator.escritorio.clienteId), 'chave-venc')
      .expect(409)
      .expect(comCodigo('CERTIFICADO_VENCIDO'));
    expect(await contarPedidos(ator.escritorio.id)).toBe(0);
    const sequencia = await admin.emissaoSequencia.findMany({
      where: { escritorioId: ator.escritorio.id },
    });
    expect(sequencia.every((s) => s.ultimoNumero === 0n)).toBe(true);
  });

  it('certificado ausente: 404 CERTIFICADO_NAO_CADASTRADO sem criar pedido', async () => {
    const ator = await novoAtor(false);

    await emitir(ator.sessao, corpo(ator.escritorio.clienteId), 'chave-sem')
      .expect(404)
      .expect(comCodigo('CERTIFICADO_NAO_CADASTRADO'));
    expect(await contarPedidos(ator.escritorio.id)).toBe(0);
  });

  it('regime diferente de Simples Nacional: 422 REGIME_NAO_SUPORTADO', async () => {
    const ator = await novoAtor();
    await admin.cliente.update({
      where: { id: ator.escritorio.clienteId },
      data: { crt: 3 },
    });

    await emitir(ator.sessao, corpo(ator.escritorio.clienteId), 'chave-crt')
      .expect(422)
      .expect(comCodigo('REGIME_NAO_SUPORTADO'));
    expect(await contarPedidos(ator.escritorio.id)).toBe(0);
  });

  it('cliente de outro escritorio: 404 identico ao cliente inexistente', async () => {
    const dono = await novoAtor();
    const outro = await novoAtor();

    const doOutro = await emitir(
      outro.sessao,
      corpo(dono.escritorio.clienteId),
      'chave-alheia',
    ).expect(404);
    const inexistente = await emitir(
      outro.sessao,
      corpo(randomUUID()),
      'chave-alheia-2',
    ).expect(404);

    expect(doOutro.body).toEqual(inexistente.body);
    expect(await contarPedidos(dono.escritorio.id)).toBe(0);
  });

  it('GET de pedido: 200 so com o resumo, sem dados, XML nem tomador', async () => {
    const ator = await novoAtor();
    const criado = await emitir(
      ator.sessao,
      corpo(ator.escritorio.clienteId, {
        tomador: { documento: TOMADOR_DOCUMENTO, nome: TOMADOR_NOME },
      }),
      'chave-get',
    ).expect(202);

    const lido = await consultar(
      ator.sessao,
      `/emissoes/${idDe(criado)}`,
    ).expect(200);

    expect(Object.keys(lido.body as object).sort()).toEqual([
      'atualizadoEm',
      'chaveAcesso',
      'clienteId',
      'criadoEm',
      'estado',
      'id',
      'motivos',
      'numeroDps',
      'serie',
    ]);
    const texto = JSON.stringify(lido.body);
    expect(texto).not.toContain(TOMADOR_DOCUMENTO);
    expect(texto).not.toContain(TOMADOR_NOME);
    expect(texto).not.toContain('<?xml');
    expect(texto).not.toContain('"dados"');
    const criadoEm = (lido.body as { criadoEm: string }).criadoEm;
    expect(new Date(criadoEm).toISOString()).toBe(criadoEm);
  });

  it('GET de pedido de outro escritorio e inexistente: 404 identico', async () => {
    const dono = await novoAtor();
    const outro = await novoAtor();
    const criado = await emitir(
      dono.sessao,
      corpo(dono.escritorio.clienteId),
      'chave-iso',
    ).expect(202);

    const alheio = await consultar(
      outro.sessao,
      `/emissoes/${idDe(criado)}`,
    ).expect(404);
    const inexistente = await consultar(
      outro.sessao,
      `/emissoes/${randomUUID()}`,
    ).expect(404);

    expect(alheio.body).toEqual({
      codigo: 'NAO_ENCONTRADO',
      mensagem: 'Não encontrado.',
    });
    expect(alheio.body).toEqual(inexistente.body);
  });

  it('lista nao mostra pedidos de outro escritorio', async () => {
    const a = await novoAtor();
    const b = await novoAtor();
    const pedidoA = await emitir(
      a.sessao,
      corpo(a.escritorio.clienteId),
      'chave-la',
    ).expect(202);
    const pedidoB = await emitir(
      b.sessao,
      corpo(b.escritorio.clienteId),
      'chave-lb',
    ).expect(202);

    const lista = await consultar(b.sessao, '/emissoes').expect(200);

    const ids = (lista.body as { itens: { id: string }[] }).itens.map(
      (i) => i.id,
    );
    expect(ids).toEqual([idDe(pedidoB)]);
    expect(ids).not.toContain(idDe(pedidoA));
  });

  it('filtro por clienteId: so os pedidos daquele cliente', async () => {
    const ator = await novoAtor();
    const outroCliente = randomUUID();
    await admin.cliente.create({
      data: {
        id: outroCliente,
        escritorioId: ator.escritorio.id,
        cnpj: '11222333000181',
        razaoSocial: 'Segundo cliente',
        crt: 1,
        uf: 'SP',
        codigoUf: 35,
        municipio: 3550308,
      },
    });
    const pedidoPrimeiro = await emitir(
      ator.sessao,
      corpo(ator.escritorio.clienteId),
      'chave-f1',
    ).expect(202);
    await admin.emissaoPedido.create({
      data: {
        escritorioId: ator.escritorio.id,
        clienteId: outroCliente,
        chaveIdempotencia: randomUUID(),
        hashCorpo: '0'.repeat(64),
        estado: 'PENDENTE',
        serie: '1',
        numeroDps: 1n,
        dados: dadosParaJson(dadosNotaTeste()),
      },
    });

    const filtrada = await consultar(
      ator.sessao,
      `/emissoes?clienteId=${outroCliente}`,
    ).expect(200);
    const todas = await consultar(ator.sessao, '/emissoes').expect(200);

    expect((filtrada.body as { itens: unknown[] }).itens).toHaveLength(1);
    expect((todas.body as { itens: unknown[] }).itens).toHaveLength(2);
    expect(
      (todas.body as { itens: { id: string }[] }).itens.map((i) => i.id),
    ).toContain(idDe(pedidoPrimeiro));
  });

  it('paginacao de 25 pedidos de 10 em 10: sem repeticao nem lacuna', async () => {
    const ator = await novoAtor();
    for (let n = 1; n <= 25; n++) {
      await emitir(
        ator.sessao,
        corpo(ator.escritorio.clienteId),
        `chave-p${n}`,
      ).expect(202);
    }

    const referencia = await consultar(
      ator.sessao,
      '/emissoes?limite=100',
    ).expect(200);
    const padrao = await consultar(ator.sessao, '/emissoes').expect(200);
    const ids: string[] = [];
    let cursor: string | null = null;
    do {
      const query =
        cursor === null
          ? '?limite=10'
          : `?limite=10&cursor=${encodeURIComponent(cursor)}`;
      const pagina = await consultar(ator.sessao, `/emissoes${query}`).expect(
        200,
      );
      const corpoPagina = pagina.body as {
        itens: { id: string }[];
        proximoCursor: string | null;
      };
      ids.push(...corpoPagina.itens.map((i) => i.id));
      cursor = corpoPagina.proximoCursor;
    } while (cursor !== null);

    const todos = (referencia.body as { itens: { id: string }[] }).itens.map(
      (i) => i.id,
    );
    expect(todos).toHaveLength(25);
    expect(ids).toEqual(todos);
    expect(new Set(ids).size).toBe(25);
    expect((padrao.body as { itens: unknown[] }).itens).toHaveLength(20);
  });

  it.each([
    ['limite 0', '?limite=0'],
    ['limite 101', '?limite=101'],
    ['limite abc', '?limite=abc'],
    ['limite vazio', '?limite='],
    ['cursor adulterado', '?cursor=lixo!!'],
    [
      'cursor sem formato',
      `?cursor=${Buffer.from('oi').toString('base64url')}`,
    ],
  ])('listagem com %s: 400 VALIDACAO', async (_nome, query) => {
    const ator = await novoAtor();

    await consultar(ator.sessao, `/emissoes${query}`).expect(400, {
      codigo: 'VALIDACAO',
      mensagem: 'Dados inválidos.',
    });
  });

  it('corpo com campo fora do contrato (escritorioId, prestador) e 400', async () => {
    const ator = await novoAtor();

    await emitir(
      ator.sessao,
      corpo(ator.escritorio.clienteId, {
        escritorioId: 'outro',
        prestador: { cnpj: '99999999000191' },
      }),
      'chave-extra',
    ).expect(400, { codigo: 'VALIDACAO', mensagem: 'Dados inválidos.' });
    expect(await contarPedidos(ator.escritorio.id)).toBe(0);
  });

  it('corpo grande demais: 413 CORPO_GRANDE e o servidor segue de pe', async () => {
    const ator = await novoAtor();
    const base = dadosNotaTeste();

    await emitir(
      ator.sessao,
      corpo(ator.escritorio.clienteId, {
        servico: { ...base.servico, descricao: 'x'.repeat(200_000) },
      }),
      'chave-grande',
    )
      .expect(413)
      .expect(comCodigo('CORPO_GRANDE'));
    await consultar(ator.sessao, '/emissoes').expect(200);
  });

  async function pedidoAutorizadoPeloRepo(ator: Ator): Promise<string> {
    const pedidos = app.get<RepositorioPedidos>(REPOSITORIO_PEDIDOS);
    const { pedido } = await pedidos.criarComNumero({
      escritorioId: ator.escritorio.id,
      clienteId: ator.escritorio.clienteId,
      chaveIdempotencia: `dl-${randomUUID()}`,
      hashCorpo: 'hash:download',
      dados: dadosNotaTeste(),
      serie: '1',
    });
    const autorizou =
      (await pedidos.transitar(
        ator.escritorio.id,
        pedido.id,
        'PENDENTE',
        'ENVIANDO',
      )) &&
      (await pedidos.transitar(
        ator.escritorio.id,
        pedido.id,
        'ENVIANDO',
        'AUTORIZADA',
        {
          chaveAcesso: CHAVE_AUTORIZADA,
          xmlAutorizado: '<NFS-e>teste</NFS-e>',
        },
      ));
    if (!autorizou) throw new Error('transicao de teste falhou');
    return pedido.id;
  }

  function baixar(sessao: Sessao, pedidoId: string, tipo: string) {
    return request(http)
      .get(`/emissoes/${pedidoId}/documentos/${tipo}`)
      .set('Cookie', sessao.cookie);
  }

  it('XML da nota autorizada baixa com Content-Disposition da chave', async () => {
    const ator = await novoAtor(false);
    const pedidoId = await pedidoAutorizadoPeloRepo(ator);

    await baixar(ator.sessao, pedidoId, 'xml')
      .expect(200)
      .expect('Content-Type', /application\/xml/)
      .expect(
        'Content-Disposition',
        `attachment; filename="nfse-${CHAVE_AUTORIZADA}.xml"`,
      )
      .expect('<NFS-e>teste</NFS-e>');
  });

  it('PDF gera sob demanda, cachea e de cancelada gera de novo com canhoto cancelado', async () => {
    const ator = await novoAtor(false);
    const pedidoId = await pedidoAutorizadoPeloRepo(ator);
    const pedidos = app.get<RepositorioPedidos>(REPOSITORIO_PEDIDOS);

    // superagent nao parseia application/pdf: confere cabeecalhos (o conteudo ja e
    // conferido no spec do caso de uso).
    await baixar(ator.sessao, pedidoId, 'pdf')
      .expect(200)
      .expect('Content-Type', /application\/pdf/)
      .expect(
        'Content-Disposition',
        `attachment; filename="danfse-${CHAVE_AUTORIZADA}.pdf"`,
      );
    expect(pdfChamadas.at(-1)).toEqual({
      xml: '<NFS-e>teste</NFS-e>',
      cancelada: false,
    });

    await baixar(ator.sessao, pedidoId, 'pdf').expect(200);
    const chamadasAposCache = pdfChamadas.length;

    await pedidos.transitar(
      ator.escritorio.id,
      pedidoId,
      'AUTORIZADA',
      'CANCELANDO',
    );
    await pedidos.transitar(
      ator.escritorio.id,
      pedidoId,
      'CANCELANDO',
      'CANCELADA',
    );
    await baixar(ator.sessao, pedidoId, 'pdf').expect(200);
    expect(pdfChamadas.length).toBe(chamadasAposCache + 1);
    expect(pdfChamadas.at(-1)).toEqual({
      xml: '<NFS-e>teste</NFS-e>',
      cancelada: true,
    });
  });

  it('pedido ainda nao autorizado responde 409 CONFLITO', async () => {
    const ator = await novoAtor();
    const emitirRes = await emitir(
      ator.sessao,
      corpo(ator.escritorio.clienteId),
      'chave-sem-autorizacao',
    ).expect(202);

    await baixar(ator.sessao, idDe(emitirRes), 'xml')
      .expect(409)
      .expect(comCodigo('CONFLITO'));
  });

  it('tipo fora de xml|pdf e pedido de outro escritorio sao 404 sem vazar existencia', async () => {
    const ator = await novoAtor(false);
    const outro = await novoAtor(false);
    const pedidoId = await pedidoAutorizadoPeloRepo(ator);

    await baixar(ator.sessao, pedidoId, 'docx')
      .expect(404)
      .expect(comCodigo('NAO_ENCONTRADO'));
    await baixar(outro.sessao, pedidoId, 'xml')
      .expect(404)
      .expect(comCodigo('NAO_ENCONTRADO'));
  });
});
