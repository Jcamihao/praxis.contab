import {
  silenciarLogsNest,
  subirServidorRtcFalso,
  type ServidorRtcFalso,
} from '../../test/apoio/servidor-rtc-falso';
import { RtcContratoError, RtcIndisponivelError } from './erros';
import { MAX_CORPO_BYTES, requisitarJson } from './http-com-retry';

describe('requisitarJson (HTTP com retry)', () => {
  let servidor: ServidorRtcFalso;
  const esperas: number[] = [];
  const espera = (ms: number): Promise<void> => {
    esperas.push(ms);
    return Promise.resolve();
  };

  beforeEach(async () => {
    esperas.length = 0;
    silenciarLogsNest();
    servidor = await subirServidorRtcFalso();
  });
  afterEach(async () => {
    await servidor.fechar();
    jest.restoreAllMocks();
  });

  const chamar = () =>
    requisitarJson<{ ok: boolean }>(
      {
        calculadora: 'REGIME_REGULAR',
        metodo: 'POST',
        url: `${servidor.url}/calculadora/x`,
        corpo: { id: 'op-1' },
        operacaoId: 'op-1',
      },
      { espera },
    );

  it('espera 200 ms na 1a retentativa e 400 ms na 2a (multiplica pelo numero da tentativa)', async () => {
    servidor.responder = (_r, n) =>
      n < 3 ? { status: 503 } : { status: 200, corpo: { ok: true } };
    await chamar();
    expect(esperas).toEqual([200, 400]);
  });

  it.each([502, 503, 504])(
    'HTTP %i e retentado e esgota em RtcIndisponivelError',
    async (status) => {
      servidor.responder = () => ({ status });
      await expect(chamar()).rejects.toBeInstanceOf(RtcIndisponivelError);
      expect(servidor.requisicoes).toHaveLength(3);
    },
  );

  it('HTTP 4xx nao retenta: 1 chamada e RtcContratoError com so os codigos', async () => {
    servidor.responder = () => ({
      status: 422,
      corpo: {
        errors: [
          {
            code: 'VAL-001',
            detail: '<?xml version="1.0"?> 12.345.678/0001-95',
          },
        ],
      },
    });
    const erro = await chamar().catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(RtcContratoError);
    expect(servidor.requisicoes).toHaveLength(1);
    expect((erro as RtcContratoError).codigos).toEqual(['VAL-001']);
    expect((erro as Error).message).not.toMatch(/xml|12\.345/);
  });

  it('HTTP 500 (fora de 502/503/504) nao retenta e vira RtcIndisponivelError', async () => {
    servidor.responder = () => ({ status: 500 });
    await expect(chamar()).rejects.toBeInstanceOf(RtcIndisponivelError);
    expect(servidor.requisicoes).toHaveLength(1);
  });

  it('timeout e retentado e esgota em RtcIndisponivelError', async () => {
    servidor.responder = () => ({
      status: 200,
      corpo: { ok: true },
      atrasoMs: 300,
    });
    const erro = requisitarJson(
      {
        calculadora: 'SIMPLES_NACIONAL',
        metodo: 'GET',
        url: `${servidor.url}/versao`,
      },
      { timeoutMs: 50, espera },
    );
    await expect(erro).rejects.toBeInstanceOf(RtcIndisponivelError);
    expect(servidor.requisicoes).toHaveLength(3);
  });

  it('200 com corpo que nao e JSON vira RtcContratoError sem retry', async () => {
    servidor.responder = () => ({
      status: 200,
      texto: '<html>nao json</html>',
    });
    await expect(chamar()).rejects.toBeInstanceOf(RtcContratoError);
    expect(servidor.requisicoes).toHaveLength(1);
  });

  it.each([500, 501, 429, 404])(
    'HTTP %i nao retenta (1 chamada)',
    async (status) => {
      servidor.responder = () => ({ status });
      await expect(chamar()).rejects.toBeDefined();
      expect(servidor.requisicoes).toHaveLength(1);
    },
  );

  it('erro de rede (conexao recusada) e retentado 2 vezes e esgota em RtcIndisponivelError', async () => {
    const url = `${servidor.url}/calculadora/x`;
    await servidor.fechar(); // porta fechada: ECONNREFUSED
    const erro = requisitarJson(
      { calculadora: 'REGIME_REGULAR', metodo: 'GET', url },
      { espera },
    );
    await expect(erro).rejects.toBeInstanceOf(RtcIndisponivelError);
    expect(esperas).toEqual([200, 400]);
  });

  it('erro de rede passageiro: retenta e depois de 1 falha devolve o sucesso', async () => {
    const real = globalThis.fetch;
    let n = 0;
    jest.spyOn(globalThis, 'fetch').mockImplementation((...args) => {
      n++;
      if (n === 1) return Promise.reject(new TypeError('fetch failed'));
      return real(...args);
    });
    servidor.responder = () => ({ status: 200, corpo: { ok: true } });
    await expect(chamar()).resolves.toEqual({ ok: true });
    expect(n).toBe(2);
    expect(esperas).toEqual([200]);
  });

  it('a espera base e injetavel (esperaBaseMs) e multiplica pela tentativa', async () => {
    servidor.responder = () => ({ status: 503 });
    await requisitarJson(
      {
        calculadora: 'REGIME_REGULAR',
        metodo: 'GET',
        url: `${servidor.url}/x`,
      },
      { espera, esperaBaseMs: 7 },
    ).catch(() => undefined);
    expect(esperas).toEqual([7, 14]);
  });

  it('o timeout vale POR CHAMADA: 3 chamadas de 60 ms passam com timeout de 100 ms', async () => {
    servidor.responder = (_r, n) => ({
      status: n < 3 ? 503 : 200,
      corpo: { ok: true },
      atrasoMs: 60,
    });
    const res = await requisitarJson<{ ok: boolean }>(
      {
        calculadora: 'REGIME_REGULAR',
        metodo: 'GET',
        url: `${servidor.url}/x`,
      },
      { timeoutMs: 100, espera },
    );
    expect(res).toEqual({ ok: true });
    expect(servidor.requisicoes).toHaveLength(3);
  });

  it('resposta maior que o limite (content-length) vira RtcContratoError CORPO_GRANDE sem retry', async () => {
    servidor.responder = () => ({
      status: 200,
      texto: `{"x":"${'a'.repeat(MAX_CORPO_BYTES)}"}`,
    });
    const erro = await chamar().catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(RtcContratoError);
    expect((erro as RtcContratoError).codigos).toEqual(['CORPO_GRANDE']);
    expect(servidor.requisicoes).toHaveLength(1);
  });

  it('corpo vazio com 200: RtcContratoError', async () => {
    servidor.responder = () => ({ status: 200, texto: '' });
    await expect(chamar()).rejects.toBeInstanceOf(RtcContratoError);
  });
});
