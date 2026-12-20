import {
  ESPERA_PADRAO_MS,
  FalhaSefinIndisponivel,
  classificarStatus,
  esperaRetryAfter,
} from './classificador-erros';

describe('classificarStatus', () => {
  it.each([200, 201])('%i e sucesso', (status) => {
    expect(classificarStatus(status)).toBe('SUCESSO');
  });

  it.each([400, 409, 422])('%i e recusa', (status) => {
    expect(classificarStatus(status)).toBe('RECUSA');
  });

  it.each([401, 403])('%i e acesso negado', (status) => {
    expect(classificarStatus(status)).toBe('ACESSO_NEGADO');
  });

  it('404 e nao encontrada', () => {
    expect(classificarStatus(404)).toBe('NAO_ENCONTRADA');
  });

  it('429 e limite de taxa', () => {
    expect(classificarStatus(429)).toBe('LIMITE_TAXA');
  });

  it.each([500, 502, 503, 504])('%i e indisponivel', (status) => {
    expect(classificarStatus(status)).toBe('INDISPONIVEL');
  });

  it('status inesperado conta como indisponivel', () => {
    expect(classificarStatus(302)).toBe('INDISPONIVEL');
  });
});

describe('esperaRetryAfter', () => {
  it('sem cabecalho usa o padrao de 5 s', () => {
    expect(esperaRetryAfter(undefined)).toBe(ESPERA_PADRAO_MS);
    expect(ESPERA_PADRAO_MS).toBe(5000);
  });

  it('segundos viram milissegundos', () => {
    expect(esperaRetryAfter('3')).toBe(3000);
  });

  it('zero segundos e zero de espera', () => {
    expect(esperaRetryAfter('0')).toBe(0);
  });

  it('valor acima de 30 s e limitado a 30 s', () => {
    expect(esperaRetryAfter('120')).toBe(30000);
  });

  it.each(['abc', '-1', '1.5', 'Wed, 21 Oct 2026 07:28:00 GMT', ''])(
    'valor invalido %p usa o padrao',
    (valor) => {
      expect(esperaRetryAfter(valor)).toBe(5000);
    },
  );
});

describe('FalhaSefinIndisponivel', () => {
  it('tem mensagem fixa, sem causa original', () => {
    const erro = new FalhaSefinIndisponivel();
    expect(erro.message).toBe('Falha de comunicacao com a Sefin');
    expect(erro).not.toHaveProperty('cause');
  });
});
