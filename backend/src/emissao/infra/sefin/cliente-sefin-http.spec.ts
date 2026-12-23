import { Logger } from '@nestjs/common';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import * as forge from 'node-forge';
import { createHash } from 'crypto';
import { gerarPfx } from '../../../../test/apoio/certificado-teste';
import {
  iniciarSefinFalsa,
  type RespostaFalsa,
  type Requisicao,
  type SefinFalsa,
} from '../../../../test/sefin-falsa';
import {
  CertificadoNaoCadastrado,
  SefinIndisponivel,
} from '../../dominio/erros';
import type {
  CofreCertificados,
  MaterialCertificado,
} from '../certificados/cofre-certificados';
import { abrirTitularPfx } from '../certificados/leitor-pfx';
import { ClienteSefinHttp } from './cliente-sefin-http';
import { codificarXml, decodificarXml } from './protocolo-sefin';

jest.setTimeout(20000);

const CHAVE = '1234567890ABCDEFGHIJ'.repeat(2) + '1234567890';
const ID_DPS = 'DPS' + '1'.repeat(42);
const XML_DPS = '<DPS><infDPS Id="DPS1"/></DPS>';
const XML_NFSE = '<NFSe>autorizada</NFSe>';
const XML_EVENTO = '<evento>cancelamento</evento>';
const SENHA_A = 'senha-a-123';
const SENHA_B = 'senha-b-456';
const CTX_A = { escritorioId: 'esc-1', clienteId: 'cli-a' };
const CTX_B = { escritorioId: 'esc-1', clienteId: 'cli-b' };
const CTX_SEM_CERT = { escritorioId: 'esc-1', clienteId: 'cli-x' };

class CofreFalso implements CofreCertificados {
  readonly materiais: MaterialCertificado[] = [];
  readonly limpezas: jest.Mock[] = [];

  constructor(
    private readonly segredos: Map<string, { pfx: Buffer; senha: string }>,
  ) {}

  abrir(escritorioId: string, clienteId: string): Promise<MaterialCertificado> {
    const segredo = this.segredos.get(`${escritorioId}:${clienteId}`);
    if (segredo === undefined) {
      return Promise.reject(new CertificadoNaoCadastrado());
    }
    const pfx = Buffer.from(segredo.pfx);
    const limpar = jest.fn(() => pfx.fill(0));
    const material = { pfx, senha: segredo.senha, limpar };
    this.materiais.push(material);
    this.limpezas.push(limpar);
    return Promise.resolve(material);
  }
}

function impressaoDoPfx(pfx: Buffer, senha: string): string {
  const { certificado } = abrirTitularPfx(pfx, senha);
  const pem = forge.pki.certificateToPem(certificado);
  const der = Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64');
  return createHash('sha256').update(der).digest('hex');
}

function rotear(
  mapa: Record<string, RespostaFalsa>,
): (req: Requisicao) => RespostaFalsa {
  return (req) => mapa[`${req.metodo} ${req.caminho}`] ?? { status: 404 };
}

const respostaAutorizada = (): RespostaFalsa => ({
  status: 201,
  corpo: JSON.stringify({
    chaveAcesso: CHAVE,
    nfseXmlGZipB64: codificarXml(XML_NFSE),
  }),
});

describe('ClienteSefinHttp contra a Sefin falsa', () => {
  let falsa: SefinFalsa;
  let pfxA: Buffer;
  let pfxB: Buffer;
  let cofre: CofreFalso;
  let esperas: number[];

  beforeAll(async () => {
    falsa = await iniciarSefinFalsa();
    pfxA = gerarPfx({ senha: SENHA_A, titular: 'Cliente A' });
    pfxB = gerarPfx({ senha: SENHA_B, titular: 'Cliente B' });
  });

  afterAll(async () => {
    await falsa.fechar();
  });

  beforeEach(() => {
    falsa.recebidas.splice(0);
    falsa.programar(() => ({ status: 500 }));
    esperas = [];
    cofre = new CofreFalso(
      new Map([
        [
          `${CTX_A.escritorioId}:${CTX_A.clienteId}`,
          { pfx: pfxA, senha: SENHA_A },
        ],
        [
          `${CTX_B.escritorioId}:${CTX_B.clienteId}`,
          { pfx: pfxB, senha: SENHA_B },
        ],
      ]),
    );
  });

  const criar = (): ClienteSefinHttp =>
    new ClienteSefinHttp(cofre, {
      baseUrl: falsa.url,
      ca: falsa.ca,
      timeoutMs: 300,
      esperar: (ms) => {
        esperas.push(ms);
        return Promise.resolve();
      },
    });

  describe('envio de DPS', () => {
    it('autorizada devolve AUTORIZADA e envia o XML em GZip Base64', async () => {
      falsa.programar(respostaAutorizada);

      const resultado = await criar().enviarDps(XML_DPS, CTX_A);

      expect(resultado).toEqual({
        tipo: 'AUTORIZADA',
        chaveAcesso: CHAVE,
        xml: XML_NFSE,
      });
      const enviado = JSON.parse(falsa.recebidas[0].corpo) as {
        dpsXmlGZipB64: string;
      };
      expect(decodificarXml(enviado.dpsXmlGZipB64)).toBe(XML_DPS);
    });

    it('recusa 400 com erros devolve REJEITADA e nao retenta', async () => {
      falsa.programar(() => ({
        status: 400,
        corpo: JSON.stringify({
          erros: [{ codigo: 'E0014', descricao: 'DPS ja existe' }],
        }),
      }));

      const resultado = await criar().enviarDps(XML_DPS, CTX_A);

      expect(resultado).toEqual({
        tipo: 'REJEITADA',
        motivos: ['E0014 - DPS ja existe'],
      });
      expect(falsa.recebidas).toHaveLength(1);
    });

    it('timeout devolve INCERTA, nunca REJEITADA', async () => {
      falsa.programar(() => ({ ...respostaAutorizada(), atrasoMs: 2000 }));

      await expect(criar().enviarDps(XML_DPS, CTX_A)).resolves.toEqual({
        tipo: 'INCERTA',
      });
    });

    it('resposta ilegivel devolve INCERTA', async () => {
      falsa.programar(() => ({ status: 200, corpo: 'lixo nao json' }));

      await expect(criar().enviarDps(XML_DPS, CTX_A)).resolves.toEqual({
        tipo: 'INCERTA',
      });
    });

    it('conexao derrubada devolve INCERTA', async () => {
      falsa.programar(() => ({ derrubar: true }));

      await expect(criar().enviarDps(XML_DPS, CTX_A)).resolves.toEqual({
        tipo: 'INCERTA',
      });
    });

    it('403 devolve REJEITADA com ACESSO_NEGADO e nao conta no disjuntor', async () => {
      falsa.programar(() => ({ status: 403 }));
      const cliente = criar();
      for (let i = 0; i < 5; i++) {
        await expect(cliente.enviarDps(XML_DPS, CTX_A)).resolves.toEqual({
          tipo: 'REJEITADA',
          motivos: ['ACESSO_NEGADO'],
        });
      }
      falsa.programar(respostaAutorizada);
      await expect(cliente.enviarDps(XML_DPS, CTX_A)).resolves.toMatchObject({
        tipo: 'AUTORIZADA',
      });
    });

    it('429 com Retry-After espera o valor informado e depois autoriza', async () => {
      let chamadas = 0;
      falsa.programar(() =>
        ++chamadas === 1
          ? { status: 429, headers: { 'Retry-After': '3' } }
          : respostaAutorizada(),
      );

      const resultado = await criar().enviarDps(XML_DPS, CTX_A);

      expect(resultado).toMatchObject({ tipo: 'AUTORIZADA' });
      expect(esperas).toEqual([3000]);
      expect(falsa.recebidas).toHaveLength(2);
    });

    it('Retry-After acima do teto de 30 s e limitado a 30 s', async () => {
      let chamadas = 0;
      falsa.programar(() =>
        ++chamadas === 1
          ? { status: 429, headers: { 'Retry-After': '120' } }
          : respostaAutorizada(),
      );

      await criar().enviarDps(XML_DPS, CTX_A);

      expect(esperas).toEqual([30000]);
    });

    it('429 repetido devolve INCERTA e nao abre o disjuntor', async () => {
      falsa.programar(() => ({ status: 429 }));
      const cliente = criar();
      for (let i = 0; i < 5; i++) {
        await expect(cliente.enviarDps(XML_DPS, CTX_A)).resolves.toEqual({
          tipo: 'INCERTA',
        });
      }
      expect(esperas).toHaveLength(10);
      falsa.programar(respostaAutorizada);
      await expect(cliente.enviarDps(XML_DPS, CTX_A)).resolves.toMatchObject({
        tipo: 'AUTORIZADA',
      });
    });

    it('tres 5xx abrem o disjuntor e a proxima chamada nem chega na falsa', async () => {
      const cliente = criar();
      for (let i = 0; i < 3; i++) {
        await expect(cliente.enviarDps(XML_DPS, CTX_A)).resolves.toEqual({
          tipo: 'INCERTA',
        });
      }
      const antes = falsa.recebidas.length;

      await expect(cliente.enviarDps(XML_DPS, CTX_A)).resolves.toEqual({
        tipo: 'INCERTA',
      });

      expect(falsa.recebidas.length).toBe(antes);
    });

    it('sem certificado cadastrado lanca o erro de dominio', async () => {
      await expect(criar().enviarDps(XML_DPS, CTX_SEM_CERT)).rejects.toThrow(
        CertificadoNaoCadastrado,
      );
    });
  });

  describe('consulta por DPS', () => {
    const rotaConsulta = (): Record<string, RespostaFalsa> => ({
      [`HEAD /dps/${ID_DPS}`]: { status: 200 },
      [`GET /dps/${ID_DPS}`]: {
        status: 200,
        corpo: JSON.stringify({ chaveAcesso: CHAVE }),
      },
      [`GET /nfse/${CHAVE}`]: {
        status: 200,
        corpo: JSON.stringify({ nfseXmlGZipB64: codificarXml(XML_NFSE) }),
      },
    });

    it('DPS nao encontrada devolve existe false', async () => {
      falsa.programar(rotear({ [`HEAD /dps/${ID_DPS}`]: { status: 404 } }));

      await expect(criar().consultarPorDps(ID_DPS, CTX_A)).resolves.toEqual({
        existe: false,
      });
    });

    it('DPS encontrada devolve chave e XML da nota', async () => {
      falsa.programar(rotear(rotaConsulta()));

      await expect(criar().consultarPorDps(ID_DPS, CTX_A)).resolves.toEqual({
        existe: true,
        chaveAcesso: CHAVE,
        xml: XML_NFSE,
      });
    });

    it('5xx lanca SefinIndisponivel e nunca devolve existe false', async () => {
      falsa.programar(() => ({ status: 503 }));

      const erro = await criar()
        .consultarPorDps(ID_DPS, CTX_A)
        .then(
          () => undefined,
          (e: unknown) => e,
        );

      expect(erro).toBeInstanceOf(SefinIndisponivel);
      expect((erro as SefinIndisponivel).codigo).toBe('SEFIN_INDISPONIVEL');
    });

    it('chave ilegivel na consulta lanca SefinIndisponivel', async () => {
      falsa.programar(
        rotear({
          ...rotaConsulta(),
          [`GET /dps/${ID_DPS}`]: {
            status: 200,
            corpo: '{"chaveAcesso":"curta"}',
          },
        }),
      );

      await expect(criar().consultarPorDps(ID_DPS, CTX_A)).rejects.toThrow(
        SefinIndisponivel,
      );
    });
  });

  describe('evento', () => {
    const caminhoEventos = `POST /nfse/${CHAVE}/eventos`;

    it('evento aceito devolve ACEITO com o XML de retorno', async () => {
      falsa.programar(
        rotear({
          [caminhoEventos]: {
            status: 201,
            corpo: JSON.stringify({
              eventoXmlGZipB64: codificarXml(XML_EVENTO),
            }),
          },
        }),
      );

      const resultado = await criar().enviarEvento(CHAVE, XML_EVENTO, CTX_A);

      expect(resultado).toEqual({ tipo: 'ACEITO', xml: XML_EVENTO });
      const enviado = JSON.parse(falsa.recebidas[0].corpo) as Record<
        string,
        string
      >;
      expect(decodificarXml(enviado.pedidoRegistroEventoXmlGZipB64)).toBe(
        XML_EVENTO,
      );
    });

    it('evento recusado devolve REJEITADO com motivos', async () => {
      falsa.programar(
        rotear({
          [caminhoEventos]: {
            status: 422,
            corpo: JSON.stringify({
              erros: [{ codigo: 'E1', descricao: 'prazo vencido' }],
            }),
          },
        }),
      );

      await expect(
        criar().enviarEvento(CHAVE, XML_EVENTO, CTX_A),
      ).resolves.toEqual({
        tipo: 'REJEITADO',
        motivos: ['E1 - prazo vencido'],
      });
    });

    it('evento com 5xx devolve INCERTO', async () => {
      falsa.programar(() => ({ status: 500 }));

      await expect(
        criar().enviarEvento(CHAVE, XML_EVENTO, CTX_A),
      ).resolves.toEqual({ tipo: 'INCERTO' });
    });

    const consultaEventos = `GET /nfse/${CHAVE}/eventos`;

    it('consulta de cancelamento: sem eventos (404) nao esta confirmado', async () => {
      falsa.programar(rotear({}));

      await expect(
        criar().consultarEventoCancelamento(CHAVE, CTX_A),
      ).resolves.toEqual({ confirmado: false });
    });

    it('consulta de cancelamento: evento registrado no corpo confirma', async () => {
      const xmlRegistrado = `<evento><infDetEvento><chNFSe>${CHAVE}</chNFSe><e101101><xDesc>Cancelamento de NFS-e</xDesc></e101101></infDetEvento></evento>`;
      falsa.programar(
        rotear({
          [consultaEventos]: {
            status: 200,
            corpo: JSON.stringify({
              eventos: [{ eventoXmlGZipB64: codificarXml(xmlRegistrado) }],
            }),
          },
        }),
      );

      await expect(
        criar().consultarEventoCancelamento(CHAVE, CTX_A),
      ).resolves.toEqual({ confirmado: true });
    });

    it('consulta de cancelamento: corpo sem XML de evento nao confirma', async () => {
      falsa.programar(
        rotear({ [consultaEventos]: { status: 200, corpo: '{}' } }),
      );

      await expect(
        criar().consultarEventoCancelamento(CHAVE, CTX_A),
      ).resolves.toEqual({ confirmado: false });
    });

    it('consulta de cancelamento: 5xx e corpo ilegivel viram SefinIndisponivel', async () => {
      falsa.programar(() => ({ status: 503 }));
      await expect(
        criar().consultarEventoCancelamento(CHAVE, CTX_A),
      ).rejects.toBeInstanceOf(SefinIndisponivel);

      falsa.programar(
        rotear({ [consultaEventos]: { status: 200, corpo: 'x' } }),
      );
      await expect(
        criar().consultarEventoCancelamento(CHAVE, CTX_A),
      ).rejects.toBeInstanceOf(SefinIndisponivel);
    });
  });

  describe('certificado e material', () => {
    it('a falsa ve o certificado do cliente certo', async () => {
      falsa.programar(respostaAutorizada);

      await criar().enviarDps(XML_DPS, CTX_A);

      expect(falsa.recebidas[0].impressaoDigital).toBe(
        impressaoDoPfx(pfxA, SENHA_A),
      );
    });

    it('dois clientes em sequencia usam cada um o seu certificado', async () => {
      falsa.programar(respostaAutorizada);
      const cliente = criar();

      await cliente.enviarDps(XML_DPS, CTX_A);
      await cliente.enviarDps(XML_DPS, CTX_B);

      expect(falsa.recebidas[0].impressaoDigital).toBe(
        impressaoDoPfx(pfxA, SENHA_A),
      );
      expect(falsa.recebidas[1].impressaoDigital).toBe(
        impressaoDoPfx(pfxB, SENHA_B),
      );
      expect(falsa.recebidas[1].impressaoDigital).not.toBe(
        falsa.recebidas[0].impressaoDigital,
      );
    });

    it('instancias separadas nao reaproveitam o material uma da outra', async () => {
      falsa.programar(respostaAutorizada);

      await criar().enviarDps(XML_DPS, CTX_A);
      await criar().enviarDps(XML_DPS, CTX_B);

      expect(falsa.recebidas[1].impressaoDigital).toBe(
        impressaoDoPfx(pfxB, SENHA_B),
      );
    });

    it.each([
      ['sucesso', respostaAutorizada],
      [
        'timeout',
        (): RespostaFalsa => ({ ...respostaAutorizada(), atrasoMs: 2000 }),
      ],
      ['erro 5xx', (): RespostaFalsa => ({ status: 500 })],
    ])(
      'limpa o material no caminho de %s e zera o PFX',
      async (_nome, programa) => {
        falsa.programar(programa);

        await criar().enviarDps(XML_DPS, CTX_A);

        expect(cofre.materiais).toHaveLength(1);
        expect(cofre.limpezas[0]).toHaveBeenCalledTimes(1);
        expect(cofre.materiais[0].pfx.every((byte) => byte === 0)).toBe(true);
      },
    );
  });

  describe('log e erros', () => {
    it('nenhuma chamada grava log, nem em sucesso, recusa, timeout ou 5xx', async () => {
      const espias = [
        jest.spyOn(console, 'log').mockImplementation(() => undefined),
        jest.spyOn(console, 'warn').mockImplementation(() => undefined),
        jest.spyOn(console, 'error').mockImplementation(() => undefined),
        jest.spyOn(console, 'info').mockImplementation(() => undefined),
        jest.spyOn(console, 'debug').mockImplementation(() => undefined),
        jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
        jest
          .spyOn(Logger.prototype, 'warn')
          .mockImplementation(() => undefined),
        jest
          .spyOn(Logger.prototype, 'error')
          .mockImplementation(() => undefined),
        jest
          .spyOn(Logger.prototype, 'debug')
          .mockImplementation(() => undefined),
      ];
      try {
        const cliente = criar();
        falsa.programar(respostaAutorizada);
        await cliente.enviarDps(XML_DPS, CTX_A);
        falsa.programar(() => ({
          status: 400,
          corpo: JSON.stringify({ erros: [{ codigo: 'E1', descricao: 'x' }] }),
        }));
        await cliente.enviarDps(XML_DPS, CTX_A);
        falsa.programar(() => ({ status: 500 }));
        await cliente.enviarDps(XML_DPS, CTX_A);
        falsa.programar(() => ({ ...respostaAutorizada(), atrasoMs: 2000 }));
        await cliente.enviarDps(XML_DPS, CTX_A);
        const registros = espias.flatMap((e) => e.mock.calls);
        expect(registros).toEqual([]);
      } finally {
        espias.forEach((e) => e.mockRestore());
      }
    });

    it('erro de falha nao carrega URL, senha nem PEM', async () => {
      falsa.programar(() => ({ status: 503 }));

      const erro = await criar()
        .consultarPorDps(ID_DPS, CTX_A)
        .then(
          () => new Error('sem erro'),
          (e: unknown) => e as Error,
        );

      expect(erro.message).not.toContain(SENHA_A);
      expect(erro.message).not.toContain(falsa.url);
      expect(erro.message).not.toContain('BEGIN');
    });

    it('idDps invalido nao chega a rede', async () => {
      const antes = falsa.recebidas.length;
      for (const ruim of [
        '../x',
        'A'.repeat(45) + '?q=1',
        'a'.repeat(45),
        'A\r\nB'.padEnd(45, 'A'),
      ]) {
        await expect(criar().consultarPorDps(ruim, CTX_A)).rejects.toThrow();
      }
      expect(falsa.recebidas.length).toBe(antes);
    });

    it('4xx inesperado no envio devolve INCERTA sem contar no disjuntor', async () => {
      falsa.programar(() => ({ status: 404, corpo: '' }));
      const cliente = criar();
      for (let i = 0; i < 5; i++) {
        await expect(cliente.enviarDps(XML_DPS, CTX_A)).resolves.toEqual({
          tipo: 'INCERTA',
        });
      }
      expect(falsa.recebidas.length).toBe(5);
    });

    it('o modulo sefin nao importa integracao-rtc', () => {
      const pasta = __dirname;
      for (const nome of readdirSync(pasta).filter(
        (n) => n.endsWith('.ts') && !n.endsWith('.spec.ts'),
      )) {
        expect(readFileSync(join(pasta, nome), 'utf8')).not.toMatch(
          /integracao-rtc/,
        );
      }
    });
  });
});
