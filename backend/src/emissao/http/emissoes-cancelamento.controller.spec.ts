import { randomBytes, randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'http';
import request from 'supertest';
import { AppModule } from '../../app.module';
import { configurarApp } from '../../configurar-app';
import {
  admin,
  criarEscritorioComCliente,
  desconectarEmissaoDeTeste,
  limparEmissaoDeTeste,
  type ClienteDeTeste,
} from '../../../test/apoio/emissao-apoio';
import { entrar, ORIGEM, type Sessao } from '../../../test/apoio/escritorio';
import {
  dadosNotaTeste,
  CHAVE_ACESSO_TESTE,
} from '../../../test/apoio/pedido-teste';
import { REPOSITORIO_PEDIDOS } from '../tokens';
import type { RepositorioPedidos } from '../dominio/portas/repositorio-pedidos';

jest.setTimeout(180000);

const CNPJ = '12345678000195';
const JUSTIFICATIVA = 'Servico nao prestado, pedido retirado pelo tomador';

type Ator = { escritorio: ClienteDeTeste; sessao: Sessao };

describe('API de cancelamento (HTTP)', () => {
  let app: INestApplication;
  let http: Server;
  let chaveAnterior: string | undefined;
  const escritorios: string[] = [];

  beforeAll(async () => {
    chaveAnterior = process.env.EMISSAO_CHAVE_MESTRA;
    process.env.EMISSAO_CHAVE_MESTRA = randomBytes(32).toString('base64');
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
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

  async function novoAtor(): Promise<Ator> {
    const escritorio = await criarEscritorioComCliente(CNPJ);
    escritorios.push(escritorio.id);
    const sessao = await entrar(http, escritorio);
    return { escritorio, sessao };
  }

  async function pedidoAutorizado(ator: Ator): Promise<string> {
    const pedidos = app.get<RepositorioPedidos>(REPOSITORIO_PEDIDOS);
    const { pedido } = await pedidos.criarComNumero({
      escritorioId: ator.escritorio.id,
      clienteId: ator.escritorio.clienteId,
      chaveIdempotencia: `aut-${randomUUID()}`,
      hashCorpo: 'hash:aut',
      dados: dadosNotaTeste(),
      serie: '1',
    });
    const ok =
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
        { chaveAcesso: CHAVE_ACESSO_TESTE, xmlAutorizado: '<NFS-e/>teste' },
      ));
    if (!ok) throw new Error('transicao de teste falhou');
    return pedido.id;
  }

  function cancelar(
    ator: Ator,
    pedidoId: string,
    corpoReq: Record<string, unknown>,
    chave: string | null = 'cancel-1',
  ) {
    const req = request(http)
      .post(`/emissoes/${pedidoId}/cancelamento`)
      .set('Origin', ORIGEM)
      .set('Cookie', ator.sessao.cookie)
      .set('X-CSRF-Token', ator.sessao.csrf);
    if (chave !== null) req.set('Idempotency-Key', chave);
    return req.send(corpoReq);
  }

  const corpo = { motivoCodigo: '2', justificativa: JUSTIFICATIVA };

  function comCodigo(codigo: string) {
    return (res: request.Response) => {
      expect((res.body as { codigo?: string }).codigo).toBe(codigo);
    };
  }

  async function estadoAtual(
    escritorioId: string,
    pedidoId: string,
  ): Promise<string> {
    const linha = await admin.emissaoPedido.findFirst({
      where: { id: pedidoId, escritorioId },
      select: { estado: true },
    });
    return linha?.estado ?? 'sumiu';
  }

  it('nota autorizada: 202 e o pedido passa a CANCELANDO', async () => {
    const ator = await novoAtor();
    const pedidoId = await pedidoAutorizado(ator);

    const res = await cancelar(ator, pedidoId, corpo).expect(202);

    expect(res.body).toEqual({ estado: 'CANCELANDO' });
    expect(await estadoAtual(ator.escritorio.id, pedidoId)).toBe('CANCELANDO');
  });

  it('cancelamento repetido com a mesma chave nao registra duas vezes', async () => {
    const ator = await novoAtor();
    const pedidoId = await pedidoAutorizado(ator);

    const primeira = await cancelar(ator, pedidoId, corpo).expect(202);
    const segunda = await cancelar(ator, pedidoId, corpo).expect(202);

    expect(segunda.body).toEqual(primeira.body);
    expect(await estadoAtual(ator.escritorio.id, pedidoId)).toBe('CANCELANDO');
  });

  it('nota nao autorizada (PENDENTE): 409 e nada muda', async () => {
    const ator = await novoAtor();
    const pedidos = app.get<RepositorioPedidos>(REPOSITORIO_PEDIDOS);
    const { pedido } = await pedidos.criarComNumero({
      escritorioId: ator.escritorio.id,
      clienteId: ator.escritorio.clienteId,
      chaveIdempotencia: `pend-${randomUUID()}`,
      hashCorpo: 'hash:pend',
      dados: dadosNotaTeste(),
      serie: '1',
    });

    await cancelar(ator, pedido.id, corpo)
      .expect(409)
      .expect(comCodigo('CONFLITO'));
    expect(await estadoAtual(ator.escritorio.id, pedido.id)).toBe('PENDENTE');
  });

  it('nota ja cancelada: 409 CONFLITO', async () => {
    const ator = await novoAtor();
    const pedidoId = await pedidoAutorizado(ator);
    await cancelar(ator, pedidoId, corpo).expect(202);
    await admin.emissaoPedido.update({
      where: { id: pedidoId },
      data: { estado: 'CANCELADA' },
    });

    await cancelar(ator, pedidoId, corpo, 'cancel-2')
      .expect(409)
      .expect(comCodigo('CONFLITO'));
  });

  it('nota de outro escritorio: 404', async () => {
    const dono = await novoAtor();
    const intruso = await novoAtor();
    const pedidoId = await pedidoAutorizado(dono);

    await cancelar(intruso, pedidoId, corpo)
      .expect(404)
      .expect(comCodigo('NAO_ENCONTRADO'));
  });

  it('pedido inexistente: 404', async () => {
    const ator = await novoAtor();

    await cancelar(ator, randomUUID(), corpo)
      .expect(404)
      .expect(comCodigo('NAO_ENCONTRADO'));
  });

  it.each([
    ['ausente', null],
    ['vazia', ''],
  ])(
    'Idempotency-Key %s: 400 CHAVE_IDEMPOTENCIA_INVALIDA',
    async (_n, chave) => {
      const ator = await novoAtor();
      const pedidoId = await pedidoAutorizado(ator);

      await cancelar(ator, pedidoId, corpo, chave)
        .expect(400)
        .expect(comCodigo('CHAVE_IDEMPOTENCIA_INVALIDA'));
      expect(await estadoAtual(ator.escritorio.id, pedidoId)).toBe(
        'AUTORIZADA',
      );
    },
  );

  it('motivo fora de 1, 2 e 9: 400 VALIDACAO (DTO)', async () => {
    const ator = await novoAtor();
    const pedidoId = await pedidoAutorizado(ator);

    await cancelar(ator, pedidoId, {
      motivoCodigo: '7',
      justificativa: JUSTIFICATIVA,
    })
      .expect(400)
      .expect(comCodigo('VALIDACAO'));
    expect(await estadoAtual(ator.escritorio.id, pedidoId)).toBe('AUTORIZADA');
  });

  it('justificativa abaixo de 15 caracteres: 400 VALIDACAO', async () => {
    const ator = await novoAtor();
    const pedidoId = await pedidoAutorizado(ator);

    await cancelar(ator, pedidoId, {
      motivoCodigo: '2',
      justificativa: 'curta',
    })
      .expect(400)
      .expect(comCodigo('VALIDACAO'));
    expect(await estadoAtual(ator.escritorio.id, pedidoId)).toBe('AUTORIZADA');
  });
});
