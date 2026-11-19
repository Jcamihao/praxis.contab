import { Logger } from '@nestjs/common';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'http';
import type { AddressInfo } from 'net';

// Logs do Nest poluem a saída do jest. Os testes que checam log capturam por conta própria.
export function silenciarLogsNest(): void {
  for (const metodo of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
    jest.spyOn(Logger.prototype, metodo).mockImplementation(() => undefined);
  }
}

// Servidor HTTP falso para testar os clientes da RTC sem os containers.
// Cada requisição recebida fica em `requisicoes`. `responder` decide a resposta
// (undefined = 404). `ocorrencia` é a n-ésima vez que aquele método+caminho chega.

export interface RequisicaoRecebida {
  metodo: string;
  caminho: string;
  query: URLSearchParams;
  corpo: unknown;
}

export interface RespostaFalsa {
  status: number;
  corpo?: unknown;
  texto?: string;
  atrasoMs?: number;
}

export type Responder = (
  requisicao: RequisicaoRecebida,
  ocorrencia: number,
) => RespostaFalsa | undefined;

export interface ServidorRtcFalso {
  url: string;
  requisicoes: RequisicaoRecebida[];
  responder: Responder;
  fechar: () => Promise<void>;
}

const lerCorpo = (req: IncomingMessage): Promise<string> =>
  new Promise((resolver, rejeitar) => {
    let dados = '';
    req.setEncoding('utf8');
    req.on('data', (parte: string) => (dados += parte));
    req.on('end', () => resolver(dados));
    req.on('error', rejeitar);
  });

export async function subirServidorRtcFalso(
  responderInicial: Responder = () => undefined,
): Promise<ServidorRtcFalso> {
  const requisicoes: RequisicaoRecebida[] = [];
  const contagem = new Map<string, number>();
  const servidor: ServidorRtcFalso = {
    url: '',
    requisicoes,
    responder: responderInicial,
    fechar: () => Promise.resolve(),
  };

  const http: Server = createServer((req, res) => {
    void atender(req, res);
  });
  const atender = async (
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const texto = await lerCorpo(req);
    const corpo = texto.length > 0 ? safeJson(texto) : undefined;
    const requisicao: RequisicaoRecebida = {
      metodo: req.method ?? 'GET',
      caminho: url.pathname,
      query: url.searchParams,
      corpo,
    };
    requisicoes.push(requisicao);
    const chave = `${requisicao.metodo} ${requisicao.caminho}`;
    const ocorrencia = (contagem.get(chave) ?? 0) + 1;
    contagem.set(chave, ocorrencia);

    const resposta = servidor.responder(requisicao, ocorrencia) ?? {
      status: 404,
      corpo: { title: 'rota nao mapeada no servidor falso' },
    };
    const enviar = (): void => {
      res.writeHead(resposta.status, {
        'Content-Type': 'application/json',
      });
      if (resposta.texto !== undefined) {
        res.end(resposta.texto);
      } else {
        res.end(JSON.stringify(resposta.corpo ?? {}));
      }
    };
    if (resposta.atrasoMs) {
      setTimeout(enviar, resposta.atrasoMs);
    } else {
      enviar();
    }
  };

  await new Promise<void>((resolver) => http.listen(0, '127.0.0.1', resolver));
  const porta = (http.address() as AddressInfo).port;
  servidor.url = `http://127.0.0.1:${porta}/api`;
  servidor.fechar = () =>
    new Promise<void>((resolver) => {
      http.closeAllConnections();
      http.close(() => resolver());
    });
  return servidor;
}

function safeJson(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    return texto;
  }
}
