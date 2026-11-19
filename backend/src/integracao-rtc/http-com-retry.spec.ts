import {
  silenciarLogsNest,
  subirServidorRtcFalso,
  type ServidorRtcFalso,
} from '../../test/apoio/servidor-rtc-falso';
import { RtcContratoError, RtcIndisponivelError } from './erros';
import { requisitarJson } from './http-com-retry';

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
});
