import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { Server } from 'http';
import type { Response as Resposta } from 'supertest';
import { configurarApp } from '../configurar-app';
import { AppModule } from '../app.module';
import { TenantPrismaService } from '../prisma/tenant-prisma.service';
import {
  apagarEscritorios,
  criarEscritorio,
  desconectarOwner,
  entrar,
  ORIGEM,
  SENHA,
} from '../../test/apoio/escritorio';

jest.setTimeout(30000);

// Corpo da resposta como 'unknown': o supertest tipa body como any.
const corpo = (r: Resposta): unknown => r.body;

const SEGREDO_ERRADO = 'outro-segredo-com-mais-de-32-caracteres-xyz';

describe('auth, CSRF e cookies (AppModule real, Postgres do compose)', () => {
  let app: INestApplication;
  let http: Server;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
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

  describe('POST /auth/login', () => {
    it('login correto devolve 204 e os dois cookies com os atributos certos', async () => {
      const u = await criarEscritorio();
      const res: Resposta = await request(http)
        .post('/auth/login')
        .set('Origin', ORIGEM)
        .send({ email: u.email, senha: u.senha })
        .expect(204);
      const cookies = res.headers['set-cookie'] as unknown as string[];
      const acesso = cookies.find((c) => c.startsWith('praxis_acesso='))!;
      const csrf = cookies.find((c) => c.startsWith('praxis_csrf='))!;

      expect(acesso).toBeDefined();
      expect(acesso).toMatch(/HttpOnly/);
      expect(acesso).toMatch(/SameSite=Lax/);
      expect(acesso).toMatch(/Path=\//);
      expect(acesso).toMatch(/Max-Age=28800/);
      expect(acesso).not.toMatch(/Secure/);

      expect(csrf).toBeDefined();
      expect(csrf).not.toMatch(/HttpOnly/);
      expect(csrf).toMatch(/SameSite=Lax/);
      expect(csrf).toMatch(/Path=\//);
      expect(csrf).toMatch(/Max-Age=28800/);
      expect(csrf).toMatch(/^praxis_csrf=[0-9a-f]{64};/);
    });

    it('login sem X-CSRF-Token mas com Origin certo funciona', async () => {
      const u = await criarEscritorio();
      await request(http)
        .post('/auth/login')
        .set('Origin', ORIGEM)
        .send({ email: u.email, senha: u.senha })
        .expect(204);
    });

    it('senha errada e e-mail inexistente dao o mesmo 401 CREDENCIAIS_INVALIDAS, sem cookie', async () => {
      const u = await criarEscritorio();
      const senhaErrada: Resposta = await request(http)
        .post('/auth/login')
        .set('Origin', ORIGEM)
        .send({ email: u.email, senha: 'senha-errada-999' })
        .expect(401);
      const emailInexistente: Resposta = await request(http)
        .post('/auth/login')
        .set('Origin', ORIGEM)
        .send({ email: `nao-existe-${u.usuarioId}@teste.praxis`, senha: SENHA })
        .expect(401);

      expect(corpo(senhaErrada)).toEqual({
        codigo: 'CREDENCIAIS_INVALIDAS',
        mensagem: expect.any(String) as unknown,
      });
      expect(corpo(emailInexistente)).toEqual(senhaErrada.body);
      expect(senhaErrada.headers['set-cookie']).toBeUndefined();
      expect(emailInexistente.headers['set-cookie']).toBeUndefined();
    });

    it('corpo invalido (e-mail mal formado) responde 400 VALIDACAO', async () => {
      const res: Resposta = await request(http)
        .post('/auth/login')
        .set('Origin', ORIGEM)
        .send({ email: 'nao-e-email', senha: SENHA })
        .expect(400);
      expect(corpo(res)).toEqual({
        codigo: 'VALIDACAO',
        mensagem: expect.any(String) as unknown,
      });
    });

    it('origem errada responde 403 CSRF_INVALIDO antes de checar a senha', async () => {
      const u = await criarEscritorio();
      const res: Resposta = await request(http)
        .post('/auth/login')
        .set('Origin', 'https://site-estranho.exemplo')
        .send({ email: u.email, senha: u.senha })
        .expect(403);
      expect(corpo(res)).toMatchObject({ codigo: 'CSRF_INVALIDO' });
    });

    it('6a tentativa de login em 1 minuto responde 429 RATE_LIMIT, mesmo com a senha certa', async () => {
      const u = await criarEscritorio();
      for (let i = 0; i < 5; i++) {
        await request(http)
          .post('/auth/login')
          .set('Origin', ORIGEM)
          .send({ email: u.email, senha: 'senha-errada-999' })
          .expect(401);
      }
      const res: Resposta = await request(http)
        .post('/auth/login')
        .set('Origin', ORIGEM)
        .send({ email: u.email, senha: u.senha })
        .expect(429);
      expect(corpo(res)).toEqual({
        codigo: 'RATE_LIMIT',
        mensagem: expect.any(String) as unknown,
      });
    });
  });

  describe('rotas protegidas e JWT', () => {
    it('GET /auth/me sem cookie responde 401 NAO_AUTENTICADO', async () => {
      const res: Resposta = await request(http).get('/auth/me').expect(401);
      expect(corpo(res)).toMatchObject({ codigo: 'NAO_AUTENTICADO' });
    });

    it('cookie com JWT assinado com outro segredo responde 401', async () => {
      const u = await criarEscritorio();
      const falso = new JwtService({ secret: SEGREDO_ERRADO }).sign({
        sub: u.usuarioId,
        escritorioId: u.id,
      });
      const res: Resposta = await request(http)
        .get('/auth/me')
        .set('Cookie', `praxis_acesso=${falso}`)
        .expect(401);
      expect(corpo(res)).toMatchObject({ codigo: 'NAO_AUTENTICADO' });
    });

    it('cookie com JWT expirado responde 401', async () => {
      const u = await criarEscritorio();
      const expirado = new JwtService({ secret: process.env.JWT_SECRET }).sign({
        sub: u.usuarioId,
        escritorioId: u.id,
        exp: Math.floor(Date.now() / 1000) - 60,
      });
      const res: Resposta = await request(http)
        .get('/auth/me')
        .set('Cookie', `praxis_acesso=${expirado}`)
        .expect(401);
      expect(corpo(res)).toMatchObject({ codigo: 'NAO_AUTENTICADO' });
    });

    it('GET /auth/me com sessao valida devolve id, e-mail e escritorioId', async () => {
      const u = await criarEscritorio();
      const sessao = await entrar(http, u);
      const res: Resposta = await request(http)
        .get('/auth/me')
        .set('Cookie', sessao.cookie)
        .expect(200);
      expect(corpo(res)).toMatchObject({
        id: u.usuarioId,
        email: u.email,
        escritorioId: u.id,
      });
    });

    it('/saude continua publico, sem cookie', async () => {
      await request(http).get('/saude').expect(200, { status: 'ok' });
    });
  });

  describe('CSRF nas rotas que alteram estado', () => {
    it('POST sem X-CSRF-Token responde 403 CSRF_INVALIDO e nao toca o banco', async () => {
      const u = await criarEscritorio();
      const sessao = await entrar(http, u);
      const tenant = app.get(TenantPrismaService);
      const comEscritorio = jest.spyOn(tenant, 'comEscritorio');
      const comLogin = jest.spyOn(tenant, 'comLogin');
      try {
        const res: Resposta = await request(http)
          .post('/auth/logout')
          .set('Cookie', sessao.cookie)
          .set('Origin', ORIGEM)
          .expect(403);
        expect(corpo(res)).toMatchObject({ codigo: 'CSRF_INVALIDO' });
        expect(comEscritorio).not.toHaveBeenCalled();
        expect(comLogin).not.toHaveBeenCalled();
      } finally {
        comEscritorio.mockRestore();
        comLogin.mockRestore();
      }
    });

    it('POST com X-CSRF-Token diferente do cookie praxis_csrf responde 403', async () => {
      const u = await criarEscritorio();
      const sessao = await entrar(http, u);
      const res: Resposta = await request(http)
        .post('/auth/logout')
        .set('Cookie', sessao.cookie)
        .set('Origin', ORIGEM)
        .set('X-CSRF-Token', 'a'.repeat(64))
        .expect(403);
      expect(corpo(res)).toMatchObject({ codigo: 'CSRF_INVALIDO' });
    });

    it('POST com token certo mas Origin de outro site responde 403', async () => {
      const u = await criarEscritorio();
      const sessao = await entrar(http, u);
      const res: Resposta = await request(http)
        .post('/auth/logout')
        .set('Cookie', sessao.cookie)
        .set('Origin', 'https://site-estranho.exemplo')
        .set('X-CSRF-Token', sessao.csrf)
        .expect(403);
      expect(corpo(res)).toMatchObject({ codigo: 'CSRF_INVALIDO' });
    });

    it('POST sem Origin nem Referer responde 403', async () => {
      const u = await criarEscritorio();
      const sessao = await entrar(http, u);
      await request(http)
        .post('/auth/logout')
        .set('Cookie', sessao.cookie)
        .set('X-CSRF-Token', sessao.csrf)
        .expect(403);
    });

    it('Referer da origem permitida vale quando Origin nao vem', async () => {
      const u = await criarEscritorio();
      const sessao = await entrar(http, u);
      await request(http)
        .post('/auth/logout')
        .set('Cookie', sessao.cookie)
        .set('Referer', `${ORIGEM}/algum/caminho`)
        .set('X-CSRF-Token', sessao.csrf)
        .expect(204);
    });

    it('POST com Origin e token certos responde 204', async () => {
      const u = await criarEscritorio();
      const sessao = await entrar(http, u);
      await request(http)
        .post('/auth/logout')
        .set('Cookie', sessao.cookie)
        .set('Origin', ORIGEM)
        .set('X-CSRF-Token', sessao.csrf)
        .expect(204);
    });
  });

  describe('POST /auth/logout', () => {
    it('limpa os dois cookies (expiram no passado, mesmo caminho)', async () => {
      const u = await criarEscritorio();
      const sessao = await entrar(http, u);
      const res: Resposta = await request(http)
        .post('/auth/logout')
        .set('Cookie', sessao.cookie)
        .set('Origin', ORIGEM)
        .set('X-CSRF-Token', sessao.csrf)
        .expect(204);
      const cookies = res.headers['set-cookie'] as unknown as string[];
      const acesso = cookies.find((c) => c.startsWith('praxis_acesso='))!;
      const csrf = cookies.find((c) => c.startsWith('praxis_csrf='))!;
      expect(acesso).toMatch(/^praxis_acesso=;.*Expires=Thu, 01 Jan 1970/);
      expect(acesso).toMatch(/Path=\//);
      expect(csrf).toMatch(/^praxis_csrf=;.*Expires=Thu, 01 Jan 1970/);
    });

    it('sem sessao responde 401 NAO_AUTENTICADO (CSRF certo, sem cookie de acesso)', async () => {
      const token = 'b'.repeat(64);
      const res: Resposta = await request(http)
        .post('/auth/logout')
        .set('Origin', ORIGEM)
        .set('Cookie', `praxis_csrf=${token}`)
        .set('X-CSRF-Token', token)
        .expect(401);
      expect(corpo(res)).toMatchObject({ codigo: 'NAO_AUTENTICADO' });
    });
  });

  describe('erros padrao', () => {
    it('corpo JSON malformado responde 400 VALIDACAO sem stack nem detalhe interno', async () => {
      const res: Resposta = await request(http)
        .post('/auth/login')
        .set('Origin', ORIGEM)
        .set('Content-Type', 'application/json')
        .send('{"email": ')
        .expect(400);
      expect(corpo(res)).toEqual({
        codigo: 'VALIDACAO',
        mensagem: expect.any(String) as unknown,
      });
      expect(res.text).not.toMatch(/stack|at [\w.]+ \(|node_modules/);
    });

    it('rota inexistente responde JSON {codigo, mensagem} sem stack', async () => {
      const res: Resposta = await request(http).get('/nao-existe').expect(404);
      expect(corpo(res)).toEqual({
        codigo: 'NAO_ENCONTRADO',
        mensagem: expect.any(String) as unknown,
      });
      expect(res.text).not.toMatch(/stack|node_modules/);
    });
  });
});
