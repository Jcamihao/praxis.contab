import { createHmac } from 'crypto';
import {
  Controller,
  Delete,
  Get,
  HttpCode,
  INestApplication,
  Module,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import request from 'supertest';
import type { Server } from 'http';
import type { Response as Resposta } from 'supertest';
import { Logger } from '@nestjs/common';
import { AppModule } from '../app.module';
import { configurarApp } from '../configurar-app';
import { Publico } from './jwt-auth.guard';
import {
  apagarEscritorios,
  apagarUsuario,
  criarEscritorio,
  desconectarOwner,
  entrar,
  ORIGEM,
  SENHA,
} from '../../test/apoio/escritorio';

jest.setTimeout(30000);

const corpo = (r: Resposta): unknown => r.body;
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');

// Assina um JWT "na mao", com o algoritmo e a chave que o teste quiser (inclui chave vazia).
const jwtManual = (
  alg: string,
  payload: object,
  chave: string | null,
): string => {
  const base = `${b64({ alg, typ: 'JWT' })}.${b64(payload)}`;
  if (chave === null) return `${base}.`;
  const hmac = alg === 'HS256' ? 'sha256' : 'sha384';
  return `${base}.${createHmac(hmac, chave).update(base).digest('base64url')}`;
};

// Controllers de teste (so aqui, nunca no codigo de producao): um por verbo e uma rota que estoura erro.
@Controller('teste-verbos')
class ControllerVerbos {
  @Put('x')
  @HttpCode(200)
  put() {
    return { ok: true };
  }
  @Patch('x')
  @HttpCode(200)
  patch() {
    return { ok: true };
  }
  @Delete('x')
  @HttpCode(200)
  apagar() {
    return { ok: true };
  }
  @Post('x')
  @HttpCode(200)
  postar() {
    return { ok: true };
  }
  @Publico()
  @Get('boom')
  boom(): never {
    throw new Error('segredo-interno-do-erro-123');
  }
}
@Module({ controllers: [ControllerVerbos] })
class ModuloVerbos {}

async function criarApp(
  trustProxy = false,
): Promise<{ app: INestApplication; http: Server }> {
  const modulo = await Test.createTestingModule({
    imports: [AppModule, ModuloVerbos],
  }).compile();
  const app = modulo.createNestApplication();
  configurarApp(app);
  if (trustProxy) {
    (
      app.getHttpAdapter().getInstance() as {
        set: (k: string, v: unknown) => void;
      }
    ).set('trust proxy', true);
  }
  await app.init();
  return { app, http: app.getHttpServer() as Server };
}

const login = (http: Server, email: string, senha: string, ip?: string) => {
  const r = request(http).post('/auth/login').set('Origin', ORIGEM);
  if (ip) r.set('X-Forwarded-For', ip);
  return r.send({ email, senha });
};

describe('seguranca de auth: JWT, CSRF, throttle, erros', () => {
  let app: INestApplication;
  let http: Server;

  beforeAll(async () => {
    ({ app, http } = await criarApp());
  });
  afterAll(async () => {
    await apagarEscritorios();
    await desconectarOwner();
    await app.close();
  });

  describe('JWT: algoritmo, segredo e prazo', () => {
    const usar = (token: string) =>
      request(http).get('/auth/me').set('Cookie', `praxis_acesso=${token}`);
    const novo = async () => {
      const u = await criarEscritorio();
      const agora = Math.floor(Date.now() / 1000);
      return {
        u,
        payload: {
          sub: u.usuarioId,
          escritorioId: u.id,
          iat: agora,
          exp: agora + 3600,
        },
      };
    };

    it('token valido montado na mao com HS256 e o segredo certo e aceito (controle do teste)', async () => {
      const { payload } = await novo();
      const token = jwtManual('HS256', payload, process.env.JWT_SECRET!);
      await usar(token).expect(200);
    });

    it('alg none (sem assinatura) responde 401', async () => {
      const { payload } = await novo();
      await usar(jwtManual('none', payload, null)).expect(401);
    });

    it('HS256 assinado com chave vazia responde 401', async () => {
      const { payload } = await novo();
      await usar(jwtManual('HS256', payload, '')).expect(401);
    });

    it('HS384 com o segredo certo responde 401 (algoritmo fixado em HS256)', async () => {
      const { payload } = await novo();
      const token = jwtManual('HS384', payload, process.env.JWT_SECRET!);
      await usar(token).expect(401);
    });

    it('token sem exp (nunca expira) responde 401', async () => {
      const { payload } = await novo();
      const { exp: _exp, ...semExp } = payload;
      void _exp;
      const token = jwtManual('HS256', semExp, process.env.JWT_SECRET!);
      await usar(token).expect(401);
    });

    it('token com sub que nao e uuid responde 401', async () => {
      const { payload } = await novo();
      const token = jwtManual(
        'HS256',
        { ...payload, sub: 'nao-e-uuid' },
        process.env.JWT_SECRET!,
      );
      await usar(token).expect(401);
    });

    it('token valido com sub de um escritorio e escritorioId de outro nao enxerga o usuario (RLS)', async () => {
      const a = await criarEscritorio();
      const b = await criarEscritorio();
      const agora = Math.floor(Date.now() / 1000);
      const token = jwtManual(
        'HS256',
        { sub: a.usuarioId, escritorioId: b.id, iat: agora, exp: agora + 60 },
        process.env.JWT_SECRET!,
      );
      await usar(token).expect(401);
    });

    it('token do usuario apagado responde 401 em /auth/me', async () => {
      const u = await criarEscritorio();
      const s = await entrar(http, u);
      await apagarUsuario(u.id, u.usuarioId);
      const res: Resposta = await request(http)
        .get('/auth/me')
        .set('Cookie', s.cookie)
        .expect(401);
      expect(corpo(res)).toMatchObject({ codigo: 'NAO_AUTENTICADO' });
    });

    it('cookie praxis_acesso no formato JSON do cookie-parser (j:{...}) responde 401, sem estourar', async () => {
      await request(http)
        .get('/auth/me')
        .set('Cookie', 'praxis_acesso=j:{"a":1}')
        .expect(401);
    });

    it('JWT emitido no login traz so sub, escritorioId, iat e exp, expira em 8 h', async () => {
      const u = await criarEscritorio();
      const s = await entrar(http, u);
      const token = s.cookie
        .split('; ')
        .find((c) => c.startsWith('praxis_acesso='))!
        .slice('praxis_acesso='.length);
      const dec = new JwtService().decode<Record<string, unknown>>(token);
      expect(Object.keys(dec).sort()).toEqual([
        'escritorioId',
        'exp',
        'iat',
        'sub',
      ]);
      expect(dec.exp).toBe((dec.iat as number) + 8 * 60 * 60);
      const cab = JSON.parse(
        Buffer.from(token.split('.')[0], 'base64url').toString(),
      ) as { alg: string };
      expect(cab.alg).toBe('HS256');
    });
  });

  describe('CSRF: comparacao do token e da origem', () => {
    const logout = async (
      mexer: (r: request.Test, csrf: string) => request.Test,
    ) => {
      const u = await criarEscritorio();
      const s = await entrar(http, u);
      return mexer(
        request(http).post('/auth/logout').set('Cookie', s.cookie),
        s.csrf,
      );
    };

    it('X-CSRF-Token que e so o comeco do token do cookie responde 403', async () => {
      const r = await logout((q, c) =>
        q.set('Origin', ORIGEM).set('X-CSRF-Token', c.slice(0, 10)),
      );
      expect(r.status).toBe(403);
    });

    it('X-CSRF-Token igual ao do cookie mais um sufixo responde 403', async () => {
      const r = await logout((q, c) =>
        q.set('Origin', ORIGEM).set('X-CSRF-Token', `${c}0`),
      );
      expect(r.status).toBe(403);
    });

    it('cookie praxis_csrf vazio e header vazio responde 403', async () => {
      const u = await criarEscritorio();
      const s = await entrar(http, u);
      const acesso = s.cookie
        .split('; ')
        .find((c) => c.startsWith('praxis_acesso='))!;
      const r = await request(http)
        .post('/auth/logout')
        .set('Cookie', `${acesso}; praxis_csrf=`)
        .set('Origin', ORIGEM)
        .set('X-CSRF-Token', '');
      expect(r.status).toBe(403);
    });

    it.each([
      ['http://localhost:4200.evil.com'],
      ['http://localhost:4200@evil.com'],
      ['http://evil.com/http://localhost:4200'],
      ['http://localhost:42000'],
      ['https://localhost:4200'],
      [`${ORIGEM}/`],
      ['null'],
    ])('Origin %s (parecido com o certo) responde 403', async (origem) => {
      const r = await logout((q, c) =>
        q.set('Origin', origem).set('X-CSRF-Token', c),
      );
      expect(r.status).toBe(403);
      expect(corpo(r)).toMatchObject({ codigo: 'CSRF_INVALIDO' });
    });

    it.each([
      ['http://localhost:4200.evil.com/x'],
      ['http://localhost:4200@evil.com/x'],
      ['http://evil.com/?http://localhost:4200'],
    ])('Referer %s (parecido com o certo) responde 403', async (ref) => {
      const r = await logout((q, c) =>
        q.set('Referer', ref).set('X-CSRF-Token', c),
      );
      expect(r.status).toBe(403);
    });

    it('Origin errado vence Referer certo: responde 403', async () => {
      const r = await logout((q, c) =>
        q
          .set('Origin', 'https://site-estranho.exemplo')
          .set('Referer', `${ORIGEM}/x`)
          .set('X-CSRF-Token', c),
      );
      expect(r.status).toBe(403);
    });

    it('login com Origin parecido (localhost:4200.evil.com) responde 403', async () => {
      const u = await criarEscritorio();
      await request(http)
        .post('/auth/login')
        .set('Origin', 'http://localhost:4200.evil.com')
        .send({ email: u.email, senha: u.senha })
        .expect(403);
    });

    it('override de metodo (header e query) nao transforma POST em GET para fugir do CSRF', async () => {
      const u = await criarEscritorio();
      const s = await entrar(http, u);
      await request(http)
        .post('/auth/logout?_method=GET')
        .set('Cookie', s.cookie)
        .set('Origin', ORIGEM)
        .set('X-HTTP-Method-Override', 'GET')
        .expect(403);
    });

    it('OPTIONS e HEAD nao executam acao nem limpam cookie', async () => {
      const u = await criarEscritorio();
      const s = await entrar(http, u);
      const op = await request(http)
        .options('/auth/logout')
        .set('Cookie', s.cookie);
      expect(op.headers['set-cookie']).toBeUndefined();
      const hd = await request(http)
        .head('/auth/logout')
        .set('Cookie', s.cookie);
      expect(hd.headers['set-cookie']).toBeUndefined();
    });

    it.each([['put'], ['patch'], ['delete']] as const)(
      '%s sem token CSRF responde 403 mesmo sem sessao; com token e Origin passa',
      async (metodo) => {
        const sem = await request(http)[metodo]('/teste-verbos/x');
        expect(sem.status).toBe(403);
        expect(corpo(sem)).toMatchObject({ codigo: 'CSRF_INVALIDO' });
        const u = await criarEscritorio();
        const s = await entrar(http, u);
        await request(http)
          [metodo]('/teste-verbos/x')
          .set('Cookie', s.cookie)
          .set('Origin', ORIGEM)
          .set('X-CSRF-Token', s.csrf)
          .expect(200);
      },
    );
  });

  describe('login: resposta', () => {
    it('devolve Cache-Control no-store e um token CSRF novo a cada login', async () => {
      const u = await criarEscritorio();
      const r1: Resposta = await login(http, u.email, u.senha).expect(204);
      const r2: Resposta = await login(http, u.email, u.senha).expect(204);
      expect(r1.headers['cache-control']).toBe('no-store');
      const csrf = (r: Resposta) =>
        (r.headers['set-cookie'] as unknown as string[])
          .find((c) => c.startsWith('praxis_csrf='))!
          .split(';')[0];
      expect(csrf(r1)).not.toBe(csrf(r2));
    });
  });

  describe('login: usuario inexistente gasta o mesmo bcrypt', () => {
    afterEach(() => jest.restoreAllMocks());

    it('e-mail inexistente chama bcrypt.compare uma vez, contra um hash falso de custo 10', async () => {
      const spy = jest.spyOn(bcrypt, 'compare');
      await login(http, 'ninguem@teste.praxis', SENHA).expect(401);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][1]).toMatch(/^\$2[aby]\$10\$/);
    });

    it('senha errada de usuario real tambem chama bcrypt.compare uma vez', async () => {
      const u = await criarEscritorio();
      const spy = jest.spyOn(bcrypt, 'compare');
      await login(http, u.email, 'senha-errada-999').expect(401);
      expect(spy).toHaveBeenCalledTimes(1);
    });
  });

  describe('login: corpo validado', () => {
    it.each([
      ['campo extra', { email: 'a@b.co', senha: 'x', admin: true }],
      ['e-mail como objeto', { email: { $ne: null }, senha: 'x' }],
      ['senha vazia', { email: 'a@b.co', senha: '' }],
      ['senha numerica', { email: 'a@b.co', senha: 123456 }],
      ['senha gigante', { email: 'a@b.co', senha: 'x'.repeat(257) }],
      ['sem corpo', {}],
    ])('%s responde 400 VALIDACAO', async (_nome, body) => {
      const res: Resposta = await request(http)
        .post('/auth/login')
        .set('Origin', ORIGEM)
        .send(body)
        .expect(400);
      expect(corpo(res)).toEqual({
        codigo: 'VALIDACAO',
        mensagem: expect.any(String) as unknown,
      });
    });
  });

  describe('limite de login', () => {
    it('5 erros de um e-mail nao travam o login de outro e-mail, do mesmo IP', async () => {
      const a = await criarEscritorio();
      const b = await criarEscritorio();
      for (let i = 0; i < 5; i++) {
        await login(http, a.email, 'errada-999').expect(401);
      }
      await login(http, a.email, a.senha).expect(429);
      await login(http, b.email, b.senha).expect(204);
    });

    it('e-mail com maiusculas e espacos cai no mesmo balde do e-mail normal', async () => {
      const a = await criarEscritorio();
      for (let i = 0; i < 5; i++) {
        await login(http, `  ${a.email.toUpperCase()} `, 'errada-999').expect(
          401,
        );
      }
      await login(http, a.email, a.senha).expect(429);
    });

    it('X-Forwarded-For nao burla o limite quando nao ha proxy confiavel', async () => {
      const a = await criarEscritorio();
      for (let i = 0; i < 5; i++) {
        await login(http, a.email, 'errada-999', `10.0.0.${i + 1}`).expect(401);
      }
      await login(http, a.email, a.senha, '10.9.9.9').expect(429);
    });

    it('401 e 429 nao seguem com cookie nem com stack', async () => {
      const a = await criarEscritorio();
      for (let i = 0; i < 5; i++) {
        await login(http, a.email, 'errada-999').expect(401);
      }
      const r = await login(http, a.email, a.senha);
      expect(r.status).toBe(429);
      expect(r.headers['set-cookie']).toBeUndefined();
      expect(r.text).not.toMatch(/stack|node_modules|Throttler/i);
    });
  });

  describe('erros: nada interno vaza', () => {
    it('erro nao tratado responde 500 ERRO_INTERNO sem mensagem nem stack, e o log so tem o nome da classe', async () => {
      const log = jest.spyOn(Logger.prototype, 'error').mockImplementation();
      try {
        const res: Resposta = await request(http)
          .get('/teste-verbos/boom')
          .expect(500);
        expect(corpo(res)).toEqual({
          codigo: 'ERRO_INTERNO',
          mensagem: expect.any(String) as unknown,
        });
        expect(res.text).not.toMatch(/segredo-interno|stack|node_modules/);
        expect(JSON.stringify(log.mock.calls)).not.toMatch(/segredo-interno/);
        expect(log).toHaveBeenCalled();
      } finally {
        log.mockRestore();
      }
    });

    it('corpo grande demais responde 413, nao 500', async () => {
      const res: Resposta = await request(http)
        .post('/auth/login')
        .set('Origin', ORIGEM)
        .send({ email: 'a@b.co', senha: 'x'.repeat(300_000) })
        .expect(413);
      expect(corpo(res)).toEqual({
        codigo: 'CORPO_GRANDE',
        mensagem: expect.any(String) as unknown,
      });
    });
  });
});

describe('seguranca de auth: Secure e proxy confiavel (apps proprios)', () => {
  afterAll(async () => {
    await apagarEscritorios();
    await desconectarOwner();
  });

  it('COOKIE_SECURE=true marca Secure nos dois cookies do login e nos do logout', async () => {
    const antes = process.env.COOKIE_SECURE;
    process.env.COOKIE_SECURE = 'true';
    let criado: { app: INestApplication; http: Server } | undefined;
    try {
      criado = await criarApp();
      const u = await criarEscritorio();
      const res: Resposta = await login(criado.http, u.email, u.senha).expect(
        204,
      );
      const cookies = res.headers['set-cookie'] as unknown as string[];
      expect(cookies).toHaveLength(2);
      for (const c of cookies) expect(c).toMatch(/; Secure/);
      const pares = cookies.map((c) => c.split(';')[0]);
      const csrf = pares
        .find((p) => p.startsWith('praxis_csrf='))!
        .slice('praxis_csrf='.length);
      const out: Resposta = await request(criado.http)
        .post('/auth/logout')
        .set('Cookie', pares.join('; '))
        .set('Origin', ORIGEM)
        .set('X-CSRF-Token', csrf)
        .expect(204);
      for (const c of out.headers['set-cookie'] as unknown as string[]) {
        expect(c).toMatch(/; Secure/);
      }
    } finally {
      if (antes === undefined) delete process.env.COOKIE_SECURE;
      else process.env.COOKIE_SECURE = antes;
      await criado?.app.close();
    }
  });

  it('com proxy confiavel, IPs diferentes tem baldes diferentes (a chave usa o IP)', async () => {
    const { app, http } = await criarApp(true);
    try {
      const a = await criarEscritorio();
      for (let i = 0; i < 5; i++) {
        await login(http, a.email, 'errada-999', '10.1.1.1').expect(401);
      }
      await login(http, a.email, a.senha, '10.1.1.1').expect(429);
      await login(http, a.email, a.senha, '10.2.2.2').expect(204);
    } finally {
      await app.close();
    }
  });
});
