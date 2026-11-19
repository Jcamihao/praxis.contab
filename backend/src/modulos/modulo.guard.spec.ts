import {
  Controller,
  HttpCode,
  INestApplication,
  Module,
  Post,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { Response as Resposta } from 'supertest';
import type { Server } from 'http';
import { configurarApp } from '../configurar-app';
import { AppModule } from '../app.module';
import { ModuloRequerido } from './modulo-requerido.decorator';
import { ModulosModule } from './modulos.module';
import {
  apagarEscritorios,
  criarEscritorio,
  desconectarOwner,
  entrar,
  ORIGEM,
  Sessao,
} from '../../test/apoio/escritorio';

jest.setTimeout(30000);

// Rota de teste definida aqui (nao no codigo de producao): exige o modulo 'conferencia'.
@Controller('teste-modulo')
class ControllerDeTeste {
  @Post('conferencia')
  @HttpCode(200)
  @ModuloRequerido('conferencia')
  rota(): { ok: boolean } {
    return { ok: true };
  }
}

@Module({ imports: [ModulosModule], controllers: [ControllerDeTeste] })
class ModuloDeTeste {}

// Corpo da resposta como 'unknown': o supertest tipa body como any.
const corpo = (r: Resposta): unknown => r.body;

const postar = (http: Server, s: Sessao) =>
  request(http)
    .post('/teste-modulo/conferencia')
    .set('Cookie', s.cookie)
    .set('Origin', ORIGEM)
    .set('X-CSRF-Token', s.csrf);

describe('ModuloGuard e contratacao por modulo', () => {
  let app: INestApplication;
  let http: Server;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      imports: [AppModule, ModuloDeTeste],
    }).compile();
    app = modulo.createNestApplication();
    configurarApp(app);
    await app.init();
    http = app.getHttpServer() as Server;
  });

  afterAll(async () => {
    await apagarEscritorios();
    await desconectarOwner();
    await app.close();
  });

  it('escritorio sem o modulo conferencia recebe 403 MODULO_NAO_CONTRATADO', async () => {
    const u = await criarEscritorio([]);
    const s = await entrar(http, u);
    const res: Resposta = await postar(http, s).expect(403);
    expect(corpo(res)).toMatchObject({ codigo: 'MODULO_NAO_CONTRATADO' });
  });

  it('modulo conferencia com ativo = false recebe 403 MODULO_NAO_CONTRATADO', async () => {
    const u = await criarEscritorio([{ modulo: 'conferencia', ativo: false }]);
    const s = await entrar(http, u);
    const res: Resposta = await postar(http, s).expect(403);
    expect(corpo(res)).toMatchObject({ codigo: 'MODULO_NAO_CONTRATADO' });
  });

  it('escritorio com o modulo conferencia ativo recebe 200', async () => {
    const u = await criarEscritorio([{ modulo: 'conferencia', ativo: true }]);
    const s = await entrar(http, u);
    await postar(http, s).expect(200, { ok: true });
  });

  it('outro modulo ativo (nfse) nao libera a rota que exige conferencia', async () => {
    const u = await criarEscritorio([{ modulo: 'nfse', ativo: true }]);
    const s = await entrar(http, u);
    const res: Resposta = await postar(http, s).expect(403);
    expect(corpo(res)).toMatchObject({ codigo: 'MODULO_NAO_CONTRATADO' });
  });

  it('modulo de outro escritorio nao libera a rota', async () => {
    const dono = await criarEscritorio([
      { modulo: 'conferencia', ativo: true },
    ]);
    const outro = await criarEscritorio([]);
    const s = await entrar(http, outro);
    expect(dono.id).not.toBe(outro.id);
    const res: Resposta = await postar(http, s).expect(403);
    expect(corpo(res)).toMatchObject({ codigo: 'MODULO_NAO_CONTRATADO' });
  });

  it('GET /auth/me lista so os modulos ativos do proprio escritorio', async () => {
    const a = await criarEscritorio([
      { modulo: 'conferencia', ativo: true },
      { modulo: 'nfse', ativo: false },
    ]);
    const b = await criarEscritorio([{ modulo: 'nfse', ativo: true }]);
    const sa = await entrar(http, a);
    const sb = await entrar(http, b);
    const ra: Resposta = await request(http)
      .get('/auth/me')
      .set('Cookie', sa.cookie)
      .expect(200);
    const rb: Resposta = await request(http)
      .get('/auth/me')
      .set('Cookie', sb.cookie)
      .expect(200);
    expect(corpo(ra)).toMatchObject({ modulos: ['conferencia'] });
    expect(corpo(rb)).toMatchObject({ modulos: ['nfse'] });
  });

  it('usuario do escritorio A nao enxerga modulos do B em /auth/me', async () => {
    const a = await criarEscritorio([]);
    await criarEscritorio([{ modulo: 'conferencia', ativo: true }]);
    const sa = await entrar(http, a);
    const ra: Resposta = await request(http)
      .get('/auth/me')
      .set('Cookie', sa.cookie)
      .expect(200);
    expect(corpo(ra)).toMatchObject({ modulos: [] });
  });
});
