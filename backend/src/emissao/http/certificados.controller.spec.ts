import { readdirSync } from 'fs';
import { randomBytes } from 'crypto';
import { connect } from 'net';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'http';
import request from 'supertest';
import { AppModule } from '../../app.module';
import { configurarApp } from '../../configurar-app';
import { gerarPfx } from '../../../test/apoio/certificado-teste';
import {
  criarEscritorioComCliente,
  desconectarEmissaoDeTeste,
  limparEmissaoDeTeste,
  linhaCrua,
} from '../../../test/apoio/emissao-apoio';
import { entrar, ORIGEM, type Sessao } from '../../../test/apoio/escritorio';
import {
  diretorioPrivado,
  TAMANHO_MAXIMO_PFX,
} from './upload-certificado.interceptor';

jest.setTimeout(60000);

const SENHA = 'senha-da-rota-9';
const CNPJ = '12345678000195';

function arquivosTemporarios(): string[] {
  return readdirSync(diretorioPrivado());
}

describe('API de certificado (HTTP)', () => {
  let app: INestApplication;
  let http: Server;
  let chaveAnterior: string | undefined;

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
    await limparEmissaoDeTeste();
    await desconectarEmissaoDeTeste();
    await app.close();
    if (chaveAnterior === undefined) delete process.env.EMISSAO_CHAVE_MESTRA;
    else process.env.EMISSAO_CHAVE_MESTRA = chaveAnterior;
  });

  function enviar(
    sessao: Sessao,
    clienteId: string,
    pfx: Buffer,
    senha = SENHA,
  ) {
    return request(http)
      .post(`/clientes/${clienteId}/certificado`)
      .set('Origin', ORIGEM)
      .set('Cookie', sessao.cookie)
      .set('X-CSRF-Token', sessao.csrf)
      .field('senha', senha)
      .attach('arquivo', pfx, {
        filename: 'a1.pfx',
        contentType: 'application/x-pkcs12',
      });
  }

  function ler(sessao: Sessao, clienteId: string) {
    return request(http)
      .get(`/clientes/${clienteId}/certificado`)
      .set('Cookie', sessao.cookie);
  }

  it('exige sessao e o modulo emissao', async () => {
    const semModulo = await criarEscritorioComCliente(CNPJ, []);
    const sessao = await entrar(http, semModulo);

    await request(http)
      .get(`/clientes/${semModulo.clienteId}/certificado`)
      .expect(401);
    await ler(sessao, semModulo.clienteId).expect(403, {
      codigo: 'MODULO_NAO_CONTRATADO',
      mensagem: 'Módulo não contratado para este escritório.',
    });
  });

  it('cadastra, devolve so o resumo publico e le de volta', async () => {
    const e = await criarEscritorioComCliente(CNPJ);
    const sessao = await entrar(http, e);
    const pfx = gerarPfx({
      senha: SENHA,
      titular: 'Titular Publico LTDA',
      cnpj: CNPJ,
    });

    const resposta = await enviar(sessao, e.clienteId, pfx).expect(201);

    expect(Object.keys(resposta.body as object).sort()).toEqual([
      'impressaoDigital',
      'titular',
      'validoAte',
    ]);
    expect((resposta.body as { titular: string }).titular).toBe(
      'Titular Publico LTDA',
    );
    expect(JSON.stringify(resposta.body)).not.toContain('PRIVATE KEY');
    const lido = await ler(sessao, e.clienteId).expect(200);
    expect(lido.body).toEqual(resposta.body);
    expect(arquivosTemporarios()).toEqual([]);
  });

  it('isolamento: escritorio B nao le nem grava certificado do cliente de A (404)', async () => {
    const a = await criarEscritorioComCliente(CNPJ);
    const b = await criarEscritorioComCliente(CNPJ);
    const sa = await entrar(http, a);
    const sb = await entrar(http, b);
    await enviar(
      sa,
      a.clienteId,
      gerarPfx({ senha: SENHA, cnpj: CNPJ }),
    ).expect(201);

    await ler(sb, a.clienteId).expect(404, {
      codigo: 'NAO_ENCONTRADO',
      mensagem: 'Não encontrado.',
    });
    await enviar(
      sb,
      a.clienteId,
      gerarPfx({ senha: SENHA, cnpj: CNPJ }),
    ).expect(404);
    await ler(sb, b.clienteId).expect(404, {
      codigo: 'CERTIFICADO_NAO_CADASTRADO',
      mensagem: 'Certificado não cadastrado para este cliente.',
    });
    expect(await linhaCrua(b.id, a.clienteId)).toBeNull();
  });

  it.each([
    [
      'vencido',
      () =>
        gerarPfx({
          senha: SENHA,
          cnpj: CNPJ,
          validoAte: new Date('2020-01-01'),
        }),
      409,
      'CERTIFICADO_VENCIDO',
    ],
    [
      'senha errada',
      () => gerarPfx({ senha: 'outra', cnpj: CNPJ }),
      422,
      'CERTIFICADO_INVALIDO',
    ],
    [
      'CNPJ diferente',
      () => gerarPfx({ senha: SENHA, cnpj: '99999999000191' }),
      422,
      'CNPJ_DIFERENTE',
    ],
    ['corrompido', () => Buffer.from('lixo'), 422, 'CERTIFICADO_INVALIDO'],
    [
      'grande demais',
      () => Buffer.alloc(TAMANHO_MAXIMO_PFX + 1024, 1),
      413,
      'ARQUIVO_GRANDE',
    ],
  ])(
    '%s: erro do contrato, nada gravado, arquivo temporario removido',
    async (_nome, gerar, status, codigo) => {
      const e = await criarEscritorioComCliente(CNPJ);
      const sessao = await entrar(http, e);

      const resposta = await enviar(sessao, e.clienteId, gerar()).expect(
        status,
      );

      expect((resposta.body as { codigo: string }).codigo).toBe(codigo);
      expect(await linhaCrua(e.id, e.clienteId)).toBeNull();
      expect(arquivosTemporarios()).toEqual([]);
    },
  );

  it('sem arquivo ou sem senha: 400 VALIDACAO', async () => {
    const e = await criarEscritorioComCliente(CNPJ);
    const sessao = await entrar(http, e);
    const pfx = gerarPfx({ senha: SENHA, cnpj: CNPJ });

    await request(http)
      .post(`/clientes/${e.clienteId}/certificado`)
      .set('Origin', ORIGEM)
      .set('Cookie', sessao.cookie)
      .set('X-CSRF-Token', sessao.csrf)
      .field('senha', SENHA)
      .expect(400, { codigo: 'VALIDACAO', mensagem: 'Dados inválidos.' });
    await enviar(sessao, e.clienteId, pfx, '').expect(400);
    expect(arquivosTemporarios()).toEqual([]);
  });

  it('cliente inexistente: 404 antes de ler o arquivo', async () => {
    const e = await criarEscritorioComCliente(CNPJ);
    const sessao = await entrar(http, e);

    await enviar(
      sessao,
      '00000000-0000-4000-8000-000000000000',
      gerarPfx({ senha: SENHA, cnpj: CNPJ }),
    ).expect(404);
    expect(arquivosTemporarios()).toEqual([]);
  });

  it('aborto no meio do upload nao deixa arquivo temporario', async () => {
    const e = await criarEscritorioComCliente(CNPJ);
    const sessao = await entrar(http, e);
    await app.listen(0, '127.0.0.1');
    const { port } = (app.getHttpServer() as Server).address() as {
      port: number;
    };
    const limite = '----aborto';
    const parcial = Buffer.concat([
      Buffer.from(
        `--${limite}\r\nContent-Disposition: form-data; name="arquivo"; filename="a.pfx"\r\nContent-Type: application/octet-stream\r\n\r\n`,
      ),
      randomBytes(2000),
    ]);
    const cabecalho = [
      `POST /clientes/${e.clienteId}/certificado HTTP/1.1`,
      'Host: 127.0.0.1',
      `Origin: ${ORIGEM}`,
      `Cookie: ${sessao.cookie}`,
      `X-CSRF-Token: ${sessao.csrf}`,
      `Content-Type: multipart/form-data; boundary=${limite}`,
      'Content-Length: 100000',
      '\r\n',
    ].join('\r\n');

    const socket = connect(port, '127.0.0.1');
    await new Promise<void>((resolve) => socket.on('connect', resolve));
    socket.write(cabecalho);
    socket.write(parcial);
    await new Promise((r) => setTimeout(r, 300));
    socket.destroy();
    await new Promise((r) => setTimeout(r, 500));

    expect(arquivosTemporarios()).toEqual([]);
    expect(await linhaCrua(e.id, e.clienteId)).toBeNull();
  });

  it('sem chave mestra no ambiente: 503 CHAVE_MESTRA_AUSENTE e nada gravado', async () => {
    const e = await criarEscritorioComCliente(CNPJ);
    const sessao = await entrar(http, e);
    const chave = process.env.EMISSAO_CHAVE_MESTRA;
    delete process.env.EMISSAO_CHAVE_MESTRA;
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const sem = modulo.createNestApplication();
    configurarApp(sem);
    try {
      await sem.init();
      const resposta = await request(sem.getHttpServer() as Server)
        .post(`/clientes/${e.clienteId}/certificado`)
        .set('Origin', ORIGEM)
        .set('Cookie', sessao.cookie)
        .set('X-CSRF-Token', sessao.csrf)
        .field('senha', SENHA)
        .attach('arquivo', gerarPfx({ senha: SENHA, cnpj: CNPJ }), 'a1.pfx')
        .expect(503);
      expect((resposta.body as { codigo: string }).codigo).toBe(
        'CHAVE_MESTRA_AUSENTE',
      );
      expect(await linhaCrua(e.id, e.clienteId)).toBeNull();
    } finally {
      await sem.close();
      if (chave === undefined) delete process.env.EMISSAO_CHAVE_MESTRA;
      else process.env.EMISSAO_CHAVE_MESTRA = chave;
    }
  });
});
