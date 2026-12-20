// Servidor HTTPS falso da Sefin, so em 127.0.0.1 com porta livre. Aceita qualquer certificado de cliente
// e registra a impressao digital de cada conexao para os testes provarem qual certificado foi usado.
import { createHash } from 'crypto';
import * as forge from 'node-forge';
import * as https from 'https';
import type { IncomingMessage, ServerResponse } from 'http';
import type { AddressInfo } from 'net';
import type { TLSSocket } from 'tls';

export type Requisicao = {
  metodo: string;
  caminho: string;
  corpo: string;
  impressaoDigital: string;
};

export type RespostaFalsa = {
  status?: number;
  corpo?: string;
  headers?: Record<string, string>;
  atrasoMs?: number;
  derrubar?: boolean;
};

export type Programa = (req: Requisicao) => RespostaFalsa;

type CertificadoServidor = { key: string; cert: string };

let certificadoServidor: CertificadoServidor | undefined;

function certificadoDeServidor(): CertificadoServidor {
  certificadoServidor ??= gerarCertificadoServidor();
  return certificadoServidor;
}

function gerarCertificadoServidor(): CertificadoServidor {
  const par = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = par.publicKey;
  cert.serialNumber = '0a';
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + 86_400_000);
  const nome = [{ name: 'commonName', value: 'Sefin falsa' }];
  cert.setSubject(nome);
  cert.setIssuer(nome);
  cert.setExtensions([
    { name: 'basicConstraints', cA: true },
    { name: 'subjectAltName', altNames: [{ type: 7, ip: '127.0.0.1' }] },
  ]);
  cert.sign(par.privateKey, forge.md.sha256.create());
  return {
    key: forge.pki.privateKeyToPem(par.privateKey),
    cert: forge.pki.certificateToPem(cert),
  };
}

function impressaoDoCliente(socket: TLSSocket): string {
  const certificado = socket.getPeerCertificate();
  if (!certificado.raw) return '';
  return createHash('sha256').update(certificado.raw).digest('hex');
}

function lerCorpo(req: NodeJS.ReadableStream): Promise<string> {
  return new Promise((resolver) => {
    let texto = '';
    req.on('data', (pedaco: Buffer | string) => (texto += pedaco.toString()));
    req.on('end', () => resolver(texto));
  });
}

export class SefinFalsa {
  readonly recebidas: Requisicao[] = [];
  private programa: Programa = () => ({ status: 500 });
  private readonly temporizadores = new Set<NodeJS.Timeout>();

  constructor(
    private readonly servidor: https.Server,
    readonly ca: string,
  ) {}

  get url(): string {
    const { port } = this.servidor.address() as AddressInfo;
    return `https://127.0.0.1:${port}`;
  }

  programar(programa: Programa): void {
    this.programa = programa;
  }

  async fechar(): Promise<void> {
    for (const t of this.temporizadores) clearTimeout(t);
    this.servidor.closeAllConnections();
    await new Promise<void>((resolver, rejeitar) =>
      this.servidor.close((erro) => (erro ? rejeitar(erro) : resolver())),
    );
  }

  async tratar(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const registro: Requisicao = {
      metodo: req.method ?? '',
      caminho: req.url ?? '',
      corpo: await lerCorpo(req),
      impressaoDigital: impressaoDoCliente(req.socket as TLSSocket),
    };
    this.recebidas.push(registro);
    const resposta = this.programa(registro);
    if (resposta.derrubar) {
      req.socket.destroy();
      return;
    }
    this.responderDepois(res, resposta);
  }

  private responderDepois(res: ServerResponse, resposta: RespostaFalsa): void {
    const enviar = (): void => {
      if (res.writableEnded || res.destroyed) return;
      res.writeHead(resposta.status ?? 500, {
        'Content-Type': 'application/json',
        ...resposta.headers,
      });
      res.end(resposta.corpo ?? '');
    };
    if (resposta.atrasoMs === undefined) return enviar();
    const timer = setTimeout(() => {
      this.temporizadores.delete(timer);
      enviar();
    }, resposta.atrasoMs);
    this.temporizadores.add(timer);
  }
}

export async function iniciarSefinFalsa(): Promise<SefinFalsa> {
  const { key, cert } = certificadoDeServidor();
  const servidor = https.createServer(
    { key, cert, requestCert: true, rejectUnauthorized: false },
    (req, res) => {
      falsa.tratar(req, res).catch(() => res.destroy());
    },
  );
  const falsa = new SefinFalsa(servidor, cert);
  await new Promise<void>((resolver) =>
    servidor.listen(0, '127.0.0.1', resolver),
  );
  return falsa;
}
