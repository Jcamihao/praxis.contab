import { validarEnv } from './env';

const SEGREDO_LONGO = 'x'.repeat(32);

const ambienteValido = {
  DATABASE_URL: 'postgresql://praxis_app:senha@127.0.0.1:5437/praxis_contab',
  DATABASE_URL_OWNER:
    'postgresql://praxis_owner:senha@127.0.0.1:5437/praxis_contab',
  PORT: '3000',
  RTC_REGIME_REGULAR_URL: 'http://127.0.0.1:8080/api',
  RTC_SIMPLES_NACIONAL_URL: 'http://127.0.0.1:8082/api',
  JWT_SECRET: SEGREDO_LONGO,
};

describe('validarEnv', () => {
  it('aceita ambiente completo e converte PORT para número', () => {
    const env = validarEnv({ ...ambienteValido });
    expect(env.PORT).toBe(3000);
    expect(env.JWT_SECRET).toBe(SEGREDO_LONGO);
    expect(env.RTC_REGIME_REGULAR_URL).toBe('http://127.0.0.1:8080/api');
  });

  it('lista os nomes ausentes e não imprime valores', () => {
    expect(() =>
      validarEnv({ ...ambienteValido, DATABASE_URL: undefined }),
    ).toThrow(/DATABASE_URL/);
  });

  it('rejeita JWT_SECRET com menos de 32 caracteres sem vazar o valor', () => {
    const env = { ...ambienteValido, JWT_SECRET: 'segredo-curto-demais' };
    let mensagem = '';
    try {
      validarEnv(env);
    } catch (erro) {
      mensagem = (erro as Error).message;
    }
    expect(mensagem).toMatch(/JWT_SECRET/);
    expect(mensagem).not.toContain('segredo-curto-demais');
  });

  it('rejeita URL de calculadora que não é http(s)', () => {
    expect(() =>
      validarEnv({ ...ambienteValido, RTC_SIMPLES_NACIONAL_URL: 'nao-e-url' }),
    ).toThrow(/RTC_SIMPLES_NACIONAL_URL/);
  });

  it('rejeita DATABASE_URL sem protocolo postgres', () => {
    expect(() =>
      validarEnv({ ...ambienteValido, DATABASE_URL: 'mysql://x:y@h/db' }),
    ).toThrow(/DATABASE_URL\b/);
  });

  it('rejeita PORT fora de 1-65535', () => {
    expect(() => validarEnv({ ...ambienteValido, PORT: '70000' })).toThrow(
      /PORT/,
    );
  });

  it('CORS_ORIGIN padrao http://localhost:4200 e COOKIE_SECURE padrao false', () => {
    const env = validarEnv({ ...ambienteValido });
    expect(env.CORS_ORIGIN).toBe('http://localhost:4200');
    expect(env.COOKIE_SECURE).toBe(false);
  });

  it('COOKIE_SECURE aceita so true ou false', () => {
    expect(
      validarEnv({ ...ambienteValido, COOKIE_SECURE: 'true' }).COOKIE_SECURE,
    ).toBe(true);
    expect(
      validarEnv({ ...ambienteValido, COOKIE_SECURE: 'false' }).COOKIE_SECURE,
    ).toBe(false);
    expect(() =>
      validarEnv({ ...ambienteValido, COOKIE_SECURE: 'sim' }),
    ).toThrow(/COOKIE_SECURE/);
  });

  it('CORS_ORIGIN precisa ser URL http(s) e guarda so a origem', () => {
    expect(
      validarEnv({
        ...ambienteValido,
        CORS_ORIGIN: 'https://app.praxis.com.br/',
      }).CORS_ORIGIN,
    ).toBe('https://app.praxis.com.br');
    expect(() =>
      validarEnv({ ...ambienteValido, CORS_ORIGIN: 'nao-e-url' }),
    ).toThrow(/CORS_ORIGIN/);
  });
});
