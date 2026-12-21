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

  it('EMISSAO_CHAVE_MESTRA e opcional: ausente nao derruba e fica undefined', () => {
    expect(
      validarEnv({ ...ambienteValido }).EMISSAO_CHAVE_MESTRA,
    ).toBeUndefined();
  });

  it('EMISSAO_CHAVE_MESTRA aceita base64 de 32 bytes', () => {
    const chave = Buffer.alloc(32, 7).toString('base64');
    expect(
      validarEnv({ ...ambienteValido, EMISSAO_CHAVE_MESTRA: chave })
        .EMISSAO_CHAVE_MESTRA,
    ).toBe(chave);
  });

  it('EMISSAO_CHAVE_MESTRA com tamanho errado falha citando so o nome', () => {
    const chave = Buffer.alloc(16, 7).toString('base64');
    let mensagem = '';
    try {
      validarEnv({ ...ambienteValido, EMISSAO_CHAVE_MESTRA: chave });
    } catch (erro) {
      mensagem = (erro as Error).message;
    }
    expect(mensagem).toMatch(/EMISSAO_CHAVE_MESTRA/);
    expect(mensagem).not.toContain(chave);
  });

  it('EMISSAO_CHAVE_MESTRA que nao e base64 falha sem mostrar o valor', () => {
    const invalida = 'nao-e-base64!!';
    let mensagem = '';
    try {
      validarEnv({ ...ambienteValido, EMISSAO_CHAVE_MESTRA: invalida });
    } catch (erro) {
      mensagem = (erro as Error).message;
    }
    expect(mensagem).toMatch(/EMISSAO_CHAVE_MESTRA/);
    expect(mensagem).not.toContain(invalida);
  });

  it('EMISSAO_CHAVE_MESTRA com bits finais nao canonicos falha', () => {
    const ok = Buffer.alloc(32, 7).toString('base64');
    const ruim = `${ok.slice(0, 42)}${ok[42] === 'B' ? 'C' : 'B'}=`;
    expect(() =>
      validarEnv({ ...ambienteValido, EMISSAO_CHAVE_MESTRA: ruim }),
    ).toThrow(/EMISSAO_CHAVE_MESTRA/);
  });
});

describe('EMISSAO_SEFIN_URL', () => {
  it('e opcional: ausente fica undefined', () => {
    expect(validarEnv({ ...ambienteValido }).EMISSAO_SEFIN_URL).toBeUndefined();
  });

  it('aceita https', () => {
    expect(
      validarEnv({
        ...ambienteValido,
        EMISSAO_SEFIN_URL: 'https://sefin.example.test',
      }).EMISSAO_SEFIN_URL,
    ).toBe('https://sefin.example.test');
  });

  it('http falha citando so o nome da variavel', () => {
    const valor = 'http://segredo.example.test/caminho';
    let mensagem = '';
    try {
      validarEnv({ ...ambienteValido, EMISSAO_SEFIN_URL: valor });
    } catch (erro) {
      mensagem = (erro as Error).message;
    }
    expect(mensagem).toMatch(/EMISSAO_SEFIN_URL/);
    expect(mensagem).not.toContain(valor);
  });
});

describe('EMISSAO_SEFIN_CA', () => {
  it('e opcional: ausente ou vazia fica undefined', () => {
    expect(validarEnv({ ...ambienteValido }).EMISSAO_SEFIN_CA).toBeUndefined();
    expect(
      validarEnv({ ...ambienteValido, EMISSAO_SEFIN_CA: '  ' })
        .EMISSAO_SEFIN_CA,
    ).toBeUndefined();
  });

  it('devolve o caminho sem espacos nas pontas', () => {
    expect(
      validarEnv({ ...ambienteValido, EMISSAO_SEFIN_CA: ' /etc/ca.pem ' })
        .EMISSAO_SEFIN_CA,
    ).toBe('/etc/ca.pem');
  });
});

describe('EMISSAO_AMBIENTE', () => {
  it('e opcional: ausente fica undefined', () => {
    expect(validarEnv({ ...ambienteValido }).EMISSAO_AMBIENTE).toBeUndefined();
  });

  it('aceita PRODUCAO e PRODUCAO_RESTRITA', () => {
    expect(
      validarEnv({ ...ambienteValido, EMISSAO_AMBIENTE: 'PRODUCAO' })
        .EMISSAO_AMBIENTE,
    ).toBe('PRODUCAO');
    expect(
      validarEnv({ ...ambienteValido, EMISSAO_AMBIENTE: 'PRODUCAO_RESTRITA' })
        .EMISSAO_AMBIENTE,
    ).toBe('PRODUCAO_RESTRITA');
  });

  it('rejeita outro valor citando so o nome da variavel', () => {
    expect(() =>
      validarEnv({ ...ambienteValido, EMISSAO_AMBIENTE: 'teste' }),
    ).toThrow(/EMISSAO_AMBIENTE/);
  });
});

describe('EMISSAO_WORKER_INTERVALO_MS', () => {
  it('ausente fica undefined (worker desligado)', () => {
    expect(
      validarEnv({ ...ambienteValido }).EMISSAO_WORKER_INTERVALO_MS,
    ).toBeUndefined();
  });

  it('aceita inteiro maior que zero e converte para numero', () => {
    expect(
      validarEnv({ ...ambienteValido, EMISSAO_WORKER_INTERVALO_MS: '5000' })
        .EMISSAO_WORKER_INTERVALO_MS,
    ).toBe(5000);
  });

  it.each(['0', '-1', '1.5', 'abc', '3600001', '99999999999'])(
    'rejeita "%s"',
    (valor) => {
      expect(() =>
        validarEnv({ ...ambienteValido, EMISSAO_WORKER_INTERVALO_MS: valor }),
      ).toThrow(/EMISSAO_WORKER_INTERVALO_MS/);
    },
  );
});
