import * as https from 'https';
import type { IncomingMessage } from 'http';
import * as forge from 'node-forge';
import type { CofreCertificados } from '../certificados/cofre-certificados';
import { abrirTitularPfx } from '../certificados/leitor-pfx';
import { FalhaSefinIndisponivel } from './classificador-erros';

export const LIMITE_CORPO_BYTES = 10 * 1024 * 1024;

export type MetodoHttp = 'GET' | 'POST' | 'HEAD';

export type RequisicaoCanal = {
  metodo: MetodoHttp;
  caminho: string;
  corpo?: string;
  escritorioId: string;
  clienteId: string;
};

export type RespostaCanal = {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  corpo: string;
};

export type OpcoesCanal = { baseUrl: string; ca?: string; timeoutMs: number };

// Canal mTLS: um Agent novo por chamada, sem cache de Agent, contexto TLS ou PEM entre chamadas.
export class CanalMtls {
  constructor(
    private readonly cofre: CofreCertificados,
    private readonly opcoes: OpcoesCanal,
  ) {
    validarBaseUrl(opcoes.baseUrl);
  }

  async requisitar(req: RequisicaoCanal): Promise<RespostaCanal> {
    const material = await this.cofre.abrir(req.escritorioId, req.clienteId);
    try {
      return await this.comMaterial(req, material.pfx, material.senha);
    } finally {
      material.limpar();
    }
  }

  private async comMaterial(
    req: RequisicaoCanal,
    pfx: Buffer,
    senha: string,
  ): Promise<RespostaCanal> {
    const titular = abrirTitularPfx(pfx, senha);
    const agente = new https.Agent({
      key: forge.pki.privateKeyToPem(titular.chave),
      cert: forge.pki.certificateToPem(titular.certificado),
      ca: this.opcoes.ca,
      keepAlive: false,
      rejectUnauthorized: true,
    });
    try {
      return await enviarHttps(this.opcoes, req, agente);
    } finally {
      agente.destroy();
    }
  }
}

function validarBaseUrl(baseUrl: string): void {
  let url: URL | undefined;
  try {
    url = new URL(baseUrl);
  } catch {
    url = undefined;
  }
  const valida =
    url !== undefined &&
    url.protocol === 'https:' &&
    url.username === '' &&
    url.password === '';
  if (!valida)
    throw new Error('URL da Sefin invalida: precisa ser https sem credenciais');
}

function enviarHttps(
  opcoes: OpcoesCanal,
  req: RequisicaoCanal,
  agente: https.Agent,
): Promise<RespostaCanal> {
  const url = new URL(opcoes.baseUrl.replace(/\/$/, '') + req.caminho);
  const corpo =
    req.corpo === undefined ? undefined : Buffer.from(req.corpo, 'utf8');
  return new Promise((resolver, rejeitar) => {
    const fracassar = (): void => {
      clearTimeout(timer);
      rejeitar(new FalhaSefinIndisponivel());
      http.destroy();
    };
    const concluir = (resposta: RespostaCanal): void => {
      clearTimeout(timer);
      resolver(resposta);
    };
    const timer = setTimeout(fracassar, opcoes.timeoutMs);
    const http = https.request(
      {
        hostname: url.hostname,
        port: url.port || 443,
        path: url.pathname + url.search,
        method: req.metodo,
        agent: agente,
        headers: cabecalhos(corpo),
      },
      (res) => coletarResposta(res, fracassar, concluir),
    );
    http.on('error', fracassar);
    http.end(corpo);
  });
}

function cabecalhos(
  corpo: Buffer | undefined,
): Record<string, string | number> {
  if (corpo === undefined) return { Accept: 'application/json' };
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'Content-Length': corpo.length,
  };
}

function coletarResposta(
  res: IncomingMessage,
  fracassar: () => void,
  resolver: (resposta: RespostaCanal) => void,
): void {
  const pedacos: Buffer[] = [];
  let tamanho = 0;
  res.on('error', fracassar);
  res.on('close', () => {
    if (!res.complete) fracassar();
  });
  res.on('data', (pedaco: Buffer) => {
    tamanho += pedaco.length;
    if (tamanho > LIMITE_CORPO_BYTES) return fracassar();
    pedacos.push(pedaco);
  });
  res.on('end', () =>
    resolver({
      status: res.statusCode ?? 0,
      headers: res.headers,
      corpo: Buffer.concat(pedacos).toString('utf8'),
    }),
  );
}
