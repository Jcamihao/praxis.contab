import { Logger } from '@nestjs/common';
import { RtcContratoError, RtcIndisponivelError } from './erros';
import type { Calculadora } from './tipos';
import type { DisjuntorRtc } from './disjuntor';

// 1 chamada inicial + 2 retentativas = 3 chamadas no total.
export const RETENTATIVAS_EXTRAS = 2;
export const ESPERA_BASE_MS = 200;
export const TIMEOUT_MS = 10_000;
// Resposta maior que isto é anomalia (as respostas reais têm poucos KB): vira erro de contrato.
export const MAX_CORPO_BYTES = 5 * 1024 * 1024;

const STATUS_RETENTAVEL = new Set([502, 503, 504]);
const logger = new Logger('IntegracaoRtc');

export interface OpcoesHttp {
  timeoutMs?: number;
  esperaBaseMs?: number;
  espera?: (ms: number) => Promise<void>;
  disjuntor?: DisjuntorRtc;
}

export interface RequisicaoRtc {
  calculadora: Calculadora;
  metodo: 'GET' | 'POST';
  url: string;
  corpo?: unknown;
  operacaoId?: string;
  interpretarResposta?: (texto: string) => unknown;
}

class CorpoGrandeError extends Error {
  constructor(readonly status: number) {
    super('corpo grande');
  }
}

const esperarDe = (ms: number): Promise<void> =>
  new Promise((resolver) => setTimeout(resolver, ms));

// Só o id da operação, a calculadora, o status e a tentativa vão para o log.
// Corpo, XML e CNPJ nunca.
export async function requisitarJson<T>(
  req: RequisicaoRtc,
  opcoes: OpcoesHttp = {},
): Promise<T> {
  if (opcoes.disjuntor) {
    return opcoes.disjuntor.executar(() =>
      requisitarJson<T>(req, { ...opcoes, disjuntor: undefined }),
    );
  }
  const timeoutMs = opcoes.timeoutMs ?? TIMEOUT_MS;
  const esperaBaseMs = opcoes.esperaBaseMs ?? ESPERA_BASE_MS;
  const espera = opcoes.espera ?? esperarDe;
  const total = 1 + RETENTATIVAS_EXTRAS;
  const operacao = req.operacaoId ?? '-';

  for (let tentativa = 1; ; tentativa++) {
    let status: number;
    let texto: string;
    try {
      const resposta = await fetch(req.url, {
        method: req.metodo,
        headers:
          req.corpo !== undefined
            ? { 'Content-Type': 'application/json', Accept: 'application/json' }
            : { Accept: 'application/json' },
        body: req.corpo !== undefined ? JSON.stringify(req.corpo) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
      status = resposta.status;
      const declarado = Number(resposta.headers.get('content-length'));
      if (declarado > MAX_CORPO_BYTES) {
        await resposta.body?.cancel();
        throw new CorpoGrandeError(status);
      }
      texto = await resposta.text();
      if (texto.length > MAX_CORPO_BYTES) throw new CorpoGrandeError(status);
    } catch (erro) {
      if (erro instanceof CorpoGrandeError) {
        logger.error(
          `operacao=${operacao} calculadora=${req.calculadora} corpo_grande tentativa=${tentativa}`,
        );
        throw new RtcContratoError(req.calculadora, erro.status, [
          'CORPO_GRANDE',
        ]);
      }
      // Só o nome da classe do erro (TimeoutError, TypeError...): a mensagem pode trazer detalhe de rede.
      const nomeBruto = (erro as { name?: unknown } | null)?.name;
      const nome = typeof nomeBruto === 'string' ? nomeBruto : 'desconhecido';
      logger.warn(
        `operacao=${operacao} calculadora=${req.calculadora} tentativa=${tentativa} falha=${nome}`,
      );
      if (tentativa < total) {
        await espera(esperaBaseMs * tentativa);
        continue;
      }
      throw new RtcIndisponivelError(req.calculadora);
    }

    logger.debug(
      `operacao=${operacao} calculadora=${req.calculadora} status=${status} tentativa=${tentativa}`,
    );

    if (status >= 200 && status < 300) {
      try {
        return (
          req.interpretarResposta
            ? req.interpretarResposta(texto)
            : JSON.parse(texto)
        ) as T;
      } catch {
        throw new RtcContratoError(req.calculadora, status, []);
      }
    }

    if (STATUS_RETENTAVEL.has(status)) {
      logger.warn(
        `operacao=${operacao} calculadora=${req.calculadora} status=${status} tentativa=${tentativa}`,
      );
      if (tentativa < total) {
        await espera(esperaBaseMs * tentativa);
        continue;
      }
      throw new RtcIndisponivelError(req.calculadora);
    }

    if (status >= 400 && status < 500) {
      logger.error(
        `operacao=${operacao} calculadora=${req.calculadora} status=${status} tentativa=${tentativa}`,
      );
      throw new RtcContratoError(
        req.calculadora,
        status,
        codigosDoCorpo(texto),
      );
    }

    logger.error(
      `operacao=${operacao} calculadora=${req.calculadora} status=${status} tentativa=${tentativa}`,
    );
    throw new RtcIndisponivelError(req.calculadora);
  }
}

// Extrai só os códigos (ex.: VAL-001, VSN-015) do corpo de erro; o resto do corpo é descartado.
function codigosDoCorpo(texto: string): string[] {
  try {
    const corpo = JSON.parse(texto) as { errors?: Array<{ code?: unknown }> };
    return (corpo.errors ?? [])
      .map((e) => e.code)
      .filter((c): c is string => typeof c === 'string');
  } catch {
    return [];
  }
}

// Opções dos clientes: o relógio é injetável para testar a validade do cache.
export interface OpcoesCliente extends OpcoesHttp {
  agora?: () => number;
}
