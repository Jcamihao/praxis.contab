import { createHash, randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Prisma, PrismaClient } from '@prisma/client';
import { Logger } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { ErroApi } from '../comum';
import {
  RtcContratoError,
  RtcEntradaInvalidaError,
  RtcIndisponivelError,
  RtcFacade,
  type CodigoAvisoClassificacao,
  type EntradaValidacaoClassificacao,
  type OperacaoRtc,
  type ResultadoRtc,
} from '../integracao-rtc';
import { PrismaModule, TenantPrismaService } from '../prisma';
import { ConferenciaModule } from './conferencia.module';
import { ConferenciaService, OPCOES_CONFERENCIA } from './conferencia.service';

jest.setTimeout(30000);

// Banco real (Postgres do compose, migrado). Sem banco ou variável, o teste FALHA (nada de skip).
function variavel(nome: string): string {
  const valor = process.env[nome];
  if (!valor) throw new Error(`${nome} ausente: suba o banco e exporte o .env`);
  return valor;
}

const FIXTURES = join(__dirname, '..', '..', 'test', 'fixtures', 'xml');
const lerFixture = (nome: string): Buffer => readFileSync(join(FIXTURES, nome));

const owner = new PrismaClient({
  datasourceUrl: variavel('DATABASE_URL_OWNER'),
});
const tenantOwner = new TenantPrismaService(owner);

// Calculadora falsa: duplo injetável no lugar da RtcFacade. Conta chamadas e concorrência.
type Comportamento = (op: OperacaoRtc, n: number) => Promise<ResultadoRtc>;

class RtcFalsa {
  chamadas: OperacaoRtc[] = [];
  emVoo = 0;
  pico = 0;
  comportamento: Comportamento = async (op) => padrao(op);
  // Avisos de classificação: padrão sem aviso. Qualquer rejeição aqui não pode derrubar o documento.
  avisos: (
    entrada: EntradaValidacaoClassificacao,
  ) => Promise<CodigoAvisoClassificacao[]> = () => Promise.resolve([]);
  validacoes: EntradaValidacaoClassificacao[] = [];

  validarClassificacao(
    entrada: EntradaValidacaoClassificacao,
  ): Promise<CodigoAvisoClassificacao[]> {
    this.validacoes.push(entrada);
    return this.avisos(entrada);
  }

  calcular(op: OperacaoRtc): Promise<ResultadoRtc> {
    this.chamadas.push(op);
    this.emVoo++;
    this.pico = Math.max(this.pico, this.emVoo);
    const n = this.chamadas.length;
    return this.comportamento(op, n).finally(() => {
      this.emVoo--;
    });
  }
}

// Resposta padrão: todo item SIMULADO com vCbs 8.80 e vIbs 0.10 (os mesmos valores do XML de teste).
function padrao(op: OperacaoRtc): Promise<ResultadoRtc> {
  return Promise.resolve({
    calculadora: op.crt === 1 ? 'SIMPLES_NACIONAL' : 'REGIME_REGULAR',
    versao: op.crt === 1 ? '0.0.6' : '1.6.1',
    itens: op.itens.map((i) => ({
      numero: i.numero,
      estado: 'SIMULADO',
      vCbs: '8.80',
      vIbs: '0.10',
    })),
  });
}

// Captura o ErroApi de uma promessa que deve falhar. Qualquer outra coisa relança.
async function erroDe(promessa: Promise<unknown>): Promise<ErroApi> {
  try {
    await promessa;
  } catch (erro) {
    if (erro instanceof ErroApi) return erro;
    throw erro;
  }
  throw new Error('esperava ErroApi, a promessa resolveu');
}

// Espera uma condição sem sleep fixo (polling curto, com teto).
async function ate(condicao: () => boolean, limiteMs = 5000): Promise<void> {
  const inicio = Date.now();
  while (!condicao()) {
    if (Date.now() - inicio > limiteMs)
      throw new Error('condição não atingida');
    await new Promise((r) => setTimeout(r, 5));
  }
}

// NF-e de saída montada com os campos que o importador lê. Valores fictícios.
type ItemXml = {
  numero: number;
  cst?: string;
  cClassTrib?: string;
  vBC?: string;
  vIBS?: string;
  vCBS?: string;
};
function nfe(opts: {
  chave: string;
  cnpj: string;
  crt?: number;
  tpNF?: number;
  itens?: ItemXml[];
}): Buffer {
  const itens = opts.itens ?? [
    {
      numero: 1,
      cst: '200',
      cClassTrib: '200003',
      vBC: '100.00',
      vIBS: '0.10',
      vCBS: '8.80',
    },
  ];
  const dets = itens
    .map((i) => {
      const cst = i.cst !== undefined ? `<CST>${i.cst}</CST>` : '';
      const cc =
        i.cClassTrib !== undefined
          ? `<cClassTrib>${i.cClassTrib}</cClassTrib>`
          : '';
      return `<det nItem="${i.numero}"><prod><cProd>${i.numero}</cProd><xProd>ITEM FICTICIO</xProd><NCM>10063021</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>100.0000000000</vUnCom><vProd>100.00</vProd></prod><imposto><IBSCBS>${cst}${cc}<gIBSCBS><vBC>${i.vBC ?? '100.00'}</vBC><vIBS>${i.vIBS ?? '0.10'}</vIBS><gCBS><vCBS>${i.vCBS ?? '8.80'}</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det>`;
    })
    .join('');
  return Buffer.from(
    `<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe${opts.chave}" versao="4.00"><ide><cUF>43</cUF><cNF>00000001</cNF><natOp>VENDA</natOp><mod>55</mod><serie>1</serie><nNF>1</nNF><dhEmi>2026-11-29T10:00:00-03:00</dhEmi><tpNF>${opts.tpNF ?? 1}</tpNF><idDest>1</idDest><cMunFG>4314902</cMunFG><tpImp>1</tpImp></ide><emit><CNPJ>${opts.cnpj}</CNPJ><xNome>EMPRESA FICTICIA</xNome><enderEmit><xLgr>RUA</xLgr><nro>1</nro><xBairro>CENTRO</xBairro><cMun>4314902</cMun><xMun>MUNICIPIO</xMun><UF>RS</UF><CEP>90000000</CEP></enderEmit><IE>1</IE><CRT>${opts.crt ?? 3}</CRT></emit>${dets}</infNFe></NFe></nfeProc>`,
    'utf8',
  );
}

const chaveDe = (n: number) => String(n).padStart(44, '0');
const cnpjDe = (n: number) => String(n).padStart(14, '0');
const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

let contador = 1000;
const proximo = () => ++contador;

type CliDef = {
  cnpj: string;
  crt: number;
  cAtivSN?: string;
  pIBSSN?: string;
  pCBSSN?: string;
};

async function criarEscritorio(clientes: CliDef[] = []): Promise<string> {
  const id = randomUUID();
  await tenantOwner.comEscritorio(id, async (tx) => {
    await tx.escritorio.create({
      data: { id, nome: `Escritorio ${id.slice(0, 8)}` },
    });
    for (const c of clientes) {
      await tx.cliente.create({
        data: {
          escritorioId: id,
          cnpj: c.cnpj,
          razaoSocial: 'Cliente ficticio',
          crt: c.crt,
          uf: 'RS',
          codigoUf: 43,
          municipio: 4314902,
          cAtivSN: c.cAtivSN,
          pIBSSN: c.pIBSSN ? new Prisma.Decimal(c.pIBSSN) : null,
          pCBSSN: c.pCBSSN ? new Prisma.Decimal(c.pCBSSN) : null,
        },
      });
    }
  });
  escritorios.push(id);
  return id;
}
const escritorios: string[] = [];

const lerDocs = (esc: string, conferenciaId?: string) =>
  tenantOwner.comEscritorio(esc, (tx) =>
    tx.documento.findMany({
      where: conferenciaId ? { conferenciaId } : {},
      include: { itens: { orderBy: { numero: 'asc' } } },
      orderBy: { criadoEm: 'asc' },
    }),
  );

const lerConf = (esc: string, id: string) =>
  tenantOwner.comEscritorio(esc, (tx) =>
    tx.conferencia.findUniqueOrThrow({ where: { id } }),
  );

let modulo: TestingModule;
let service: ConferenciaService;
let rtc: RtcFalsa;

beforeAll(async () => {
  rtc = new RtcFalsa();
  modulo = await Test.createTestingModule({
    imports: [PrismaModule, ConferenciaModule],
  })
    .overrideProvider(RtcFacade)
    .useValue(rtc)
    .overrideProvider(OPCOES_CONFERENCIA)
    .useValue({ esperaRetryMs: 0 })
    .compile();
  service = modulo.get(ConferenciaService);
});

afterAll(async () => {
  for (const id of escritorios) {
    await tenantOwner.comEscritorio(id, async (tx) => {
      await tx.conferenciaItem.deleteMany();
      await tx.documento.deleteMany();
      await tx.conferencia.deleteMany();
      await tx.cliente.deleteMany();
      await tx.escritorio.deleteMany();
    });
  }
  await modulo?.close();
  await owner.$disconnect();
});

beforeEach(() => {
  rtc.comportamento = async (op) => padrao(op);
  rtc.chamadas = [];
});

describe('criar: validação e gravação antes do cálculo', () => {
  it('201 arquivos vira LIMITE_ARQUIVOS (413) antes de gravar qualquer coisa', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(proximo()), crt: 3 }]);
    const arquivos = Array.from({ length: 201 }, (_, i) => ({
      nome: `n${i}.xml`,
      conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(1) }),
    }));
    const erro = await erroDe(service.criar(esc, arquivos));
    expect(erro).toBeInstanceOf(ErroApi);
    expect(erro.getStatus()).toBe(413);
    expect(erro.getResponse()).toEqual(
      expect.objectContaining({ codigo: 'LIMITE_ARQUIVOS' }),
    );
    expect(await lerDocs(esc)).toEqual([]);
  });

  it('200 arquivos é aceito no limite', async () => {
    const esc = await criarEscritorio([]);
    const arquivos = Array.from({ length: 200 }, (_, i) => ({
      nome: `n${i}.xml`,
      conteudo: Buffer.from('<x/>'),
    }));
    const { id } = await service.criar(esc, arquivos);
    expect(typeof id).toBe('string');
    await service.aguardarFila();
  });

  it('retorna o id depois de gravar os documentos e antes de calcular', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(1), crt: 3 }]);
    let libera!: () => void;
    const portao = new Promise<void>((r) => (libera = r));
    rtc.comportamento = async (op) => {
      await portao;
      return padrao(op);
    };
    const xml = nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(1) });
    const { id } = await service.criar(esc, [{ nome: 'a.xml', conteudo: xml }]);
    const docs = await lerDocs(esc, id);
    expect(docs).toHaveLength(1);
    expect(docs[0].status).toBe('processando');
    expect(docs[0].tipo).toBe('NFE');
    expect(docs[0].nomeArquivo).toBe('a.xml');
    expect(Buffer.from(docs[0].xmlOriginal, 'base64').equals(xml)).toBe(true);
    expect((await lerConf(esc, id)).status).toBe('processando');
    libera();
    await service.aguardarFila();
    expect((await lerConf(esc, id)).status).toBe('concluida');
  });

  it('chave repetida sequencial gera um só Documento', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(1), crt: 3 }]);
    const xml = nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(1) });
    const { id } = await service.criar(esc, [
      { nome: 'a.xml', conteudo: xml },
      { nome: 'b.xml', conteudo: xml },
    ]);
    await service.aguardarFila();
    expect(await lerDocs(esc, id)).toHaveLength(1);
  });

  it('chave repetida em Promise.all gera um só Documento', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(1), crt: 3 }]);
    const xml = nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(1) });
    const { id } = await service.criar(esc, [
      { nome: 'a.xml', conteudo: xml },
      { nome: 'b.xml', conteudo: xml },
    ]);
    await service.aguardarFila();
    expect(await lerDocs(esc, id)).toHaveLength(1);
  });

  it('chave repetida no mesmo escritório (outra conferência) é descartada em silêncio', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(1), crt: 3 }]);
    const xml = nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(1) });
    await service.criar(esc, [{ nome: 'a.xml', conteudo: xml }]);
    await service.aguardarFila();
    const segunda = await service.criar(esc, [
      { nome: 'a.xml', conteudo: xml },
    ]);
    await service.aguardarFila();
    expect(await lerDocs(esc, segunda.id)).toEqual([]);
    expect(await lerDocs(esc)).toHaveLength(1);
  });

  it('arquivo acima de 5 MB é rejeitado (ARQUIVO_GRANDE) e não quebra o lote', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(1), crt: 3 }]);
    const grande = Buffer.alloc(5 * 1024 * 1024 + 1, 0x20);
    const { id } = await service.criar(esc, [
      { nome: 'grande.xml', conteudo: grande },
      {
        nome: 'ok.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(1) }),
      },
    ]);
    await service.aguardarFila();
    const docs = await lerDocs(esc, id);
    expect(docs.map((d) => d.status).sort()).toEqual([
      'calculado',
      'rejeitado',
    ]);
    const rej = docs.find((d) => d.status === 'rejeitado');
    expect(rej?.motivo).toBe('ARQUIVO_GRANDE');
  });
});

describe('processar documento: pendências, falhas e estados', () => {
  it('documento sem cliente cadastrado fica pendente CLIENTE_NAO_CADASTRADO e não chama a calculadora', async () => {
    const esc = await criarEscritorio([]);
    const { id } = await service.criar(esc, [
      {
        nome: 'a.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(9) }),
      },
    ]);
    await service.aguardarFila();
    const [doc] = await lerDocs(esc, id);
    expect(doc.status).toBe('pendente');
    expect(doc.pendencia).toBe('CLIENTE_NAO_CADASTRADO');
    expect(rtc.chamadas).toHaveLength(0);
  });

  it('cliente com CRT 2 fica pendente CRT_NAO_SUPORTADO', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(2), crt: 2 }]);
    const { id } = await service.criar(esc, [
      {
        nome: 'a.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(2), crt: 2 }),
      },
    ]);
    await service.aguardarFila();
    const [doc] = await lerDocs(esc, id);
    expect([doc.status, doc.pendencia]).toEqual([
      'pendente',
      'CRT_NAO_SUPORTADO',
    ]);
    expect(rtc.chamadas).toHaveLength(0);
  });

  it('RtcIndisponivelError tenta duas vezes e vira falha_temporaria, sem item e sem divergência', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(3), crt: 3 }]);
    rtc.comportamento = () =>
      Promise.reject(new RtcIndisponivelError('REGIME_REGULAR'));
    const { id } = await service.criar(esc, [
      {
        nome: 'a.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(3) }),
      },
    ]);
    await service.aguardarFila();
    const [doc] = await lerDocs(esc, id);
    expect(doc.status).toBe('falha_temporaria');
    expect(doc.motivo).toBeNull();
    expect(doc.itens).toEqual([]);
    expect(rtc.chamadas).toHaveLength(2);
  });

  it('RtcContratoError e RtcEntradaInvalidaError viram falha_temporaria sem gravar item', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(4), crt: 3 }]);
    rtc.comportamento = (_op, n) =>
      Promise.reject(
        n === 1
          ? new RtcContratoError('REGIME_REGULAR', 422, ['X'])
          : new RtcEntradaInvalidaError('itens'),
      );
    const { id } = await service.criar(esc, [
      {
        nome: 'a.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(4) }),
      },
    ]);
    await service.aguardarFila();
    const [doc] = await lerDocs(esc, id);
    expect(doc.status).toBe('falha_temporaria');
    expect(doc.itens).toEqual([]);
  });

  it('item ERRO da calculadora não derruba os outros itens do documento', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(5), crt: 3 }]);
    rtc.comportamento = () =>
      Promise.resolve({
        calculadora: 'REGIME_REGULAR',
        versao: '1.6.1',
        itens: [
          {
            numero: 1,
            estado: 'ERRO',
            erro: { codigo: 'REG-011', descricao: 'Alíquota inválida' },
          },
          { numero: 2, estado: 'SIMULADO', vCbs: '8.80', vIbs: '0.10' },
        ],
      });
    const xml = nfe({
      chave: chaveDe(proximo()),
      cnpj: cnpjDe(5),
      itens: [
        {
          numero: 1,
          cst: '200',
          cClassTrib: '200003',
          vBC: '100.00',
          vIBS: '0.10',
          vCBS: '8.80',
        },
        {
          numero: 2,
          cst: '200',
          cClassTrib: '200003',
          vBC: '100.00',
          vIBS: '0.10',
          vCBS: '8.80',
        },
      ],
    });
    const { id } = await service.criar(esc, [{ nome: 'a.xml', conteudo: xml }]);
    await service.aguardarFila();
    const [doc] = await lerDocs(esc, id);
    expect(doc.status).toBe('calculado');
    const [i1, i2] = doc.itens;
    expect(i1).toMatchObject({ estado: 'erro', erroCodigo: 'REG-011' });
    expect(i2).toMatchObject({ estado: 'ok' });
  });

  it('item sem cst não é enviado: erro DADOS_INSUFICIENTES, e sem itens enviáveis a calculadora não é chamada', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(6), crt: 3 }]);
    const xml = nfe({
      chave: chaveDe(proximo()),
      cnpj: cnpjDe(6),
      itens: [
        {
          numero: 1,
          cClassTrib: '200003',
          vBC: '100.00',
          vIBS: '0.10',
          vCBS: '8.80',
        },
      ],
    });
    const { id } = await service.criar(esc, [{ nome: 'a.xml', conteudo: xml }]);
    await service.aguardarFila();
    const [doc] = await lerDocs(esc, id);
    expect(doc.status).toBe('calculado');
    expect(doc.itens[0]).toMatchObject({
      estado: 'erro',
      erroCodigo: 'DADOS_INSUFICIENTES',
    });
    expect(rtc.chamadas).toHaveLength(0);
  });

  it('CRT 1 sem cadastro do Simples: itens viram DADOS_INSUFICIENTES sem chamar a calculadora', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(7), crt: 1 }]);
    const xml = nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(7), crt: 1 });
    const { id } = await service.criar(esc, [{ nome: 'a.xml', conteudo: xml }]);
    await service.aguardarFila();
    const [doc] = await lerDocs(esc, id);
    expect(doc.itens[0].erroCodigo).toBe('DADOS_INSUFICIENTES');
    expect(rtc.chamadas).toHaveLength(0);
  });

  it('CRT 1 com cadastro completo envia o Simples à calculadora', async () => {
    const esc = await criarEscritorio([
      {
        cnpj: cnpjDe(8),
        crt: 1,
        cAtivSN: '1001',
        pIBSSN: '0.1000',
        pCBSSN: '0.9000',
      },
    ]);
    const xml = nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(8), crt: 1 });
    await service.criar(esc, [{ nome: 'a.xml', conteudo: xml }]);
    await service.aguardarFila();
    expect(rtc.chamadas[0]).toMatchObject({ crt: 1, tpDoc: '55' });
    expect(rtc.chamadas[0].itens[0]).toMatchObject({
      cAtivSN: '1001',
      pIBSSN: '0.1000',
      pCBSSN: '0.9000',
    });
  });

  it('erro inesperado numa calculadora falsa só afeta aquele documento', async () => {
    const esc = await criarEscritorio([
      { cnpj: cnpjDe(10), crt: 3 },
      { cnpj: cnpjDe(11), crt: 3 },
    ]);
    // Só a primeira chamada explode; a segunda segue normal.
    rtc.comportamento = (op) =>
      rtc.chamadas.length === 1
        ? Promise.reject(new TypeError('falha inesperada'))
        : padrao(op);
    const { id } = await service.criar(esc, [
      {
        nome: 'a.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(10) }),
      },
      {
        nome: 'b.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(11) }),
      },
    ]);
    await service.aguardarFila();
    const docs = await lerDocs(esc, id);
    expect(docs.map((d) => d.status).sort()).toEqual([
      'calculado',
      'falha_temporaria',
    ]);
    expect((await lerConf(esc, id)).status).toBe('concluida');
  });

  it('valores string são preservados no banco (42.24 não vira 42.2)', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(12), crt: 3 }]);
    rtc.comportamento = (op) =>
      Promise.resolve({
        calculadora: 'REGIME_REGULAR',
        versao: '1.6.1',
        itens: op.itens.map((i) => ({
          numero: i.numero,
          estado: 'SIMULADO',
          vCbs: '42.24',
          vIbs: '0.10',
        })),
      });
    const xml = nfe({
      chave: chaveDe(proximo()),
      cnpj: cnpjDe(12),
      itens: [
        {
          numero: 1,
          cst: '200',
          cClassTrib: '200003',
          vBC: '100.00',
          vIBS: '0.10',
          vCBS: '42.24',
        },
      ],
    });
    const { id } = await service.criar(esc, [{ nome: 'a.xml', conteudo: xml }]);
    await service.aguardarFila();
    const [doc] = await lerDocs(esc, id);
    expect(doc.itens[0]).toMatchObject({
      estado: 'ok',
      vCbsNota: new Prisma.Decimal('42.24'),
    });
    expect(doc.itens[0].vCbsCalculado?.toFixed(2)).toBe('42.24');
  });

  it('divergência de 0.01 grava estado divergente com diferença', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(13), crt: 3 }]);
    const xml = nfe({
      chave: chaveDe(proximo()),
      cnpj: cnpjDe(13),
      itens: [
        {
          numero: 1,
          cst: '200',
          cClassTrib: '200003',
          vBC: '100.00',
          vIBS: '0.10',
          vCBS: '8.81',
        },
      ],
    });
    const { id } = await service.criar(esc, [{ nome: 'a.xml', conteudo: xml }]);
    await service.aguardarFila();
    const [doc] = await lerDocs(esc, id);
    expect(doc.itens[0].estado).toBe('divergente');
    expect(doc.itens[0].diferenca?.toFixed()).toBe('-0.01');
  });

  it('versoes da conferência recebem as calculadoras usadas, sem apagar a outra', async () => {
    const esc = await criarEscritorio([
      { cnpj: cnpjDe(14), crt: 3 },
      {
        cnpj: cnpjDe(15),
        crt: 1,
        cAtivSN: '1001',
        pIBSSN: '0.1000',
        pCBSSN: '0.9000',
      },
    ]);
    const { id } = await service.criar(esc, [
      {
        nome: 'a.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(14) }),
      },
      {
        nome: 'b.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(15), crt: 1 }),
      },
    ]);
    await service.aguardarFila();
    expect((await lerConf(esc, id)).versoes).toEqual({
      REGIME_REGULAR: '1.6.1',
      SIMPLES_NACIONAL: '0.0.6',
    });
  });

  it('concorrência máxima de 3 cálculos simultâneos', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(16), crt: 3 }]);
    const soltar: Array<() => void> = [];
    rtc.comportamento = (op) =>
      new Promise<ResultadoRtc>((resolve) => {
        soltar.push(() => {
          void padrao(op).then(resolve);
        });
      });
    const arquivos = Array.from({ length: 6 }, () => ({
      nome: 'a.xml',
      conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(16) }),
    }));
    await service.criar(esc, arquivos);
    try {
      await ate(() => soltar.length >= 3);
      await new Promise((r) => setTimeout(r, 20));
      expect(soltar.length).toBe(3);
      for (let liberados = 0; liberados < 6; liberados++) {
        await ate(() => soltar.length > 0);
        soltar.shift()?.();
      }
      await service.aguardarFila();
      expect(rtc.pico).toBe(3);
      expect(rtc.chamadas).toHaveLength(6);
    } finally {
      // falha do teste não pode deixar cálculo preso (a fila e o banco travariam o resto da suíte)
      rtc.comportamento = async (op) => padrao(op);
      soltar.splice(0).forEach((liberar) => liberar());
    }
  });
});

describe('isolamento e segurança', () => {
  it('arquivo hostil (DOCTYPE) é rejeitado sem persistir conteúdo; a chave é o hash', async () => {
    const esc = await criarEscritorio([]);
    const hostil = lerFixture('doctype-entidade-externa.xml');
    const { id } = await service.criar(esc, [
      { nome: 'hostil.xml', conteudo: hostil },
      {
        nome: 'ok.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(1) }),
      },
    ]);
    await service.aguardarFila();
    const docs = await lerDocs(esc, id);
    const rej = docs.find((d) => d.status === 'rejeitado');
    expect(rej).toMatchObject({
      motivo: 'XML_INVALIDO',
      xmlOriginal: '',
      chaveAcesso: `REJEITADO:${sha256(hostil)}`,
      tipo: null,
      emitenteCnpj: null,
    });
    expect(JSON.stringify(docs)).not.toContain('ENTIDADE');
  });

  it('o mesmo arquivo hostil enviado duas vezes vira um só documento', async () => {
    const esc = await criarEscritorio([]);
    const hostil = lerFixture('billion-laughs.xml');
    const { id } = await service.criar(esc, [
      { nome: 'a.xml', conteudo: hostil },
      { nome: 'b.xml', conteudo: hostil },
    ]);
    await service.aguardarFila();
    expect(await lerDocs(esc, id)).toHaveLength(1);
  });

  it('lote misto: NF-e Simples, NF-e regime normal, XML inválido, CNPJ sem cliente e item com erro', async () => {
    const esc = await criarEscritorio([
      {
        cnpj: cnpjDe(21),
        crt: 1,
        cAtivSN: '1001',
        pIBSSN: '0.1000',
        pCBSSN: '0.9000',
      },
      { cnpj: cnpjDe(22), crt: 3 },
    ]);
    rtc.comportamento = async (op) => {
      if (op.crt === 3 && op.itens.some((i) => i.numero === 9)) {
        return {
          calculadora: 'REGIME_REGULAR',
          versao: '1.6.1',
          itens: [
            {
              numero: 9,
              estado: 'ERRO',
              erro: { codigo: 'REG-001', descricao: 'x' },
            },
          ],
        };
      }
      return padrao(op);
    };
    const { id } = await service.criar(esc, [
      {
        nome: '1.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(21), crt: 1 }),
      },
      {
        nome: '2.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(22) }),
      },
      { nome: '3.xml', conteudo: Buffer.from('nao e xml') },
      {
        nome: '4.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(99) }),
      },
      {
        nome: '5.xml',
        conteudo: nfe({
          chave: chaveDe(proximo()),
          cnpj: cnpjDe(22),
          itens: [
            {
              numero: 9,
              cst: '200',
              cClassTrib: '200003',
              vBC: '100.00',
              vIBS: '0.10',
              vCBS: '8.80',
            },
          ],
        }),
      },
    ]);
    await service.aguardarFila();
    const docs = await lerDocs(esc, id);
    const porNome = (nome: string) => docs.find((d) => d.nomeArquivo === nome);
    expect(porNome('1.xml')).toMatchObject({ status: 'calculado' });
    expect(porNome('2.xml')).toMatchObject({ status: 'calculado' });
    expect(porNome('3.xml')).toMatchObject({
      status: 'rejeitado',
      motivo: 'XML_INVALIDO',
    });
    expect(porNome('4.xml')).toMatchObject({
      status: 'pendente',
      pendencia: 'CLIENTE_NAO_CADASTRADO',
    });
    expect(porNome('5.xml')?.itens[0]).toMatchObject({
      estado: 'erro',
      erroCodigo: 'REG-001',
    });
    expect((await lerConf(esc, id)).status).toBe('concluida');
  });

  it('escritório B não enxerga a conferência de A', async () => {
    const a = await criarEscritorio([{ cnpj: cnpjDe(31), crt: 3 }]);
    const b = await criarEscritorio([]);
    const { id } = await service.criar(a, [
      {
        nome: 'a.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(31) }),
      },
    ]);
    await service.aguardarFila();
    expect(await lerDocs(b, id)).toEqual([]);
    await expect(
      tenantOwner.comEscritorio(b, (tx) =>
        tx.conferencia.findUnique({ where: { id } }),
      ),
    ).resolves.toBeNull();
  });

  it('mesma chave de acesso em dois escritórios não colide', async () => {
    const chave = chaveDe(777777);
    const a = await criarEscritorio([{ cnpj: cnpjDe(41), crt: 3 }]);
    const b = await criarEscritorio([{ cnpj: cnpjDe(41), crt: 3 }]);
    const xml = nfe({ chave, cnpj: cnpjDe(41) });
    const ra = await service.criar(a, [{ nome: 'a.xml', conteudo: xml }]);
    const rb = await service.criar(b, [{ nome: 'a.xml', conteudo: xml }]);
    await service.aguardarFila();
    expect(await lerDocs(a, ra.id)).toHaveLength(1);
    expect(await lerDocs(b, rb.id)).toHaveLength(1);
  });

  it('reprocessar de outro escritório responde NAO_ENCONTRADO (404), igual a inexistente', async () => {
    const a = await criarEscritorio([]);
    const b = await criarEscritorio([]);
    const { id } = await service.criar(a, [
      {
        nome: 'a.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(51) }),
      },
    ]);
    await service.aguardarFila();
    const [doc] = await lerDocs(a, id);
    for (const [esc, conf, d] of [
      [b, id, doc.id],
      [a, id, randomUUID()],
    ] as const) {
      const erro = await erroDe(service.reprocessar(esc, conf, d));
      expect(erro).toBeInstanceOf(ErroApi);
      expect(erro.getStatus()).toBe(404);
      expect(erro.getResponse()).toEqual(
        expect.objectContaining({ codigo: 'NAO_ENCONTRADO' }),
      );
    }
  });
});

describe('reprocessar', () => {
  it('falha_temporaria com a calculadora de volta chega a calculado', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(61), crt: 3 }]);
    rtc.comportamento = () =>
      Promise.reject(new RtcIndisponivelError('REGIME_REGULAR'));
    const { id } = await service.criar(esc, [
      {
        nome: 'a.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(61) }),
      },
    ]);
    await service.aguardarFila();
    const [falhou] = await lerDocs(esc, id);
    expect(falhou.status).toBe('falha_temporaria');

    rtc.comportamento = async (op) => padrao(op);
    await service.reprocessar(esc, id, falhou.id);
    await service.aguardarFila();
    const [depois] = await lerDocs(esc, id);
    expect(depois.status).toBe('calculado');
    expect(depois.itens).toHaveLength(1);
    expect((await lerConf(esc, id)).status).toBe('concluida');
  });

  it('documento de outra conferência do mesmo escritório responde 404 (não cruza conferências)', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(91), crt: 3 }]);
    const primeira = await service.criar(esc, [
      {
        nome: 'a.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(91) }),
      },
    ]);
    await service.aguardarFila();
    const segunda = await service.criar(esc, [
      {
        nome: 'b.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(91) }),
      },
    ]);
    await service.aguardarFila();
    const [doc] = await lerDocs(esc, primeira.id);
    const erro = await erroDe(service.reprocessar(esc, segunda.id, doc.id));
    expect(erro.getStatus()).toBe(404);
  });

  it('pendente vira calculado depois de cadastrar o cliente', async () => {
    const esc = await criarEscritorio([]);
    const { id } = await service.criar(esc, [
      {
        nome: 'a.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(71) }),
      },
    ]);
    await service.aguardarFila();
    const [pend] = await lerDocs(esc, id);
    expect(pend.status).toBe('pendente');
    await tenantOwner.comEscritorio(esc, (tx) =>
      tx.cliente.create({
        data: {
          escritorioId: esc,
          cnpj: cnpjDe(71),
          razaoSocial: 'Cliente ficticio',
          crt: 3,
          uf: 'RS',
          codigoUf: 43,
          municipio: 4314902,
        },
      }),
    );
    await service.reprocessar(esc, id, pend.id);
    await service.aguardarFila();
    const [depois] = await lerDocs(esc, id);
    expect(depois.status).toBe('calculado');
    expect(depois.pendencia).toBeNull();
  });

  it('documento calculado não é reprocessável (409 ESTADO_INVALIDO)', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(81), crt: 3 }]);
    const { id } = await service.criar(esc, [
      {
        nome: 'a.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(81) }),
      },
    ]);
    await service.aguardarFila();
    const [doc] = await lerDocs(esc, id);
    const erro = await erroDe(service.reprocessar(esc, id, doc.id));
    expect(erro).toBeInstanceOf(ErroApi);
    expect(erro.getStatus()).toBe(409);
    expect(erro.getResponse()).toEqual(
      expect.objectContaining({ codigo: 'ESTADO_INVALIDO' }),
    );
    expect(await lerDocs(esc, id)).toMatchObject([
      { status: 'calculado', itens: [expect.anything()] },
    ]);
  });

  it('rejeitado não é reprocessável (arquivo rejeitado não tem XML guardado)', async () => {
    const esc = await criarEscritorio([]);
    const { id } = await service.criar(esc, [
      { nome: 'a.xml', conteudo: Buffer.from('nao e xml') },
    ]);
    await service.aguardarFila();
    const [doc] = await lerDocs(esc, id);
    const erro = await erroDe(service.reprocessar(esc, id, doc.id));
    expect(erro.getStatus()).toBe(409);
  });
});

describe('revisão: falhas, encoding e fechamento da conferência', () => {
  it('erro que não é duplicata ao gravar um arquivo propaga, sem perder os outros, e o reenvio não duplica', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(70), crt: 3 }]);
    const arquivos = [1, 2, 3].map((n) => ({
      nome: `${n}.xml`,
      conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(70) }),
    }));
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const tenant = modulo.get(TenantPrismaService);
    const original = tenant.comEscritorio.bind(tenant);
    let chamada = 0;
    // 1a chamada: cria a conferência; 3a: grava o 2o arquivo (falha de banco simulada).
    const espia = jest
      .spyOn(tenant, 'comEscritorio')
      .mockImplementation((e, fn) =>
        ++chamada === 3
          ? Promise.reject(new Error('queda do banco'))
          : original(e, fn),
      );
    let falhou: unknown;
    try {
      await service.criar(esc, arquivos);
    } catch (erro) {
      falhou = erro;
    } finally {
      espia.mockRestore();
      log.mockRestore();
    }
    expect((falhou as Error).message).toBe('queda do banco');
    await service.aguardarFila();
    const docs = await lerDocs(esc);
    expect(docs).toHaveLength(2);
    expect(docs.every((d) => d.status === 'calculado')).toBe(true);

    // reenvio: os dois já gravados são duplicata; só o que faltou entra
    await service.criar(esc, arquivos);
    await service.aguardarFila();
    expect(await lerDocs(esc)).toHaveLength(3);
  });

  it('ISO-8859-1 com acento: bytes originais em base64, hash do original e reprocessar relê sem corromper', async () => {
    const esc = await criarEscritorio([]);
    const utf = nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(71) })
      .toString('utf8')
      .replace('encoding="UTF-8"', 'encoding="ISO-8859-1"')
      .replace('EMPRESA FICTICIA', 'AÇÚCAR E AÇAÍ LTDA');
    const bytes = Buffer.from(utf, 'latin1');
    expect(bytes.includes(0xc7)).toBe(true);
    const { id } = await service.criar(esc, [
      { nome: 'l1.xml', conteudo: bytes },
    ]);
    await service.aguardarFila();
    const [pendente] = await lerDocs(esc, id);
    expect(pendente).toMatchObject({
      status: 'pendente',
      pendencia: 'CLIENTE_NAO_CADASTRADO',
      hash: sha256(bytes),
    });
    expect(Buffer.from(pendente.xmlOriginal, 'base64').equals(bytes)).toBe(
      true,
    );

    await tenantOwner.comEscritorio(esc, (tx) =>
      tx.cliente.create({
        data: {
          escritorioId: esc,
          cnpj: cnpjDe(71),
          razaoSocial: 'Cliente ficticio',
          crt: 3,
          uf: 'RS',
          codigoUf: 43,
          municipio: 4314902,
        },
      }),
    );
    await service.reprocessar(esc, id, pendente.id);
    await service.aguardarFila();
    const [depois] = await lerDocs(esc, id);
    expect(depois.status).toBe('calculado');
    expect(Buffer.from(depois.xmlOriginal, 'base64').equals(bytes)).toBe(true);
  });

  it('arquivo de exatamente 5 MB não é rejeitado por tamanho; 5 MB + 1 byte é', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(72), crt: 3 }]);
    const base = nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(72) });
    const limite = 5 * 1024 * 1024;
    const exato = Buffer.concat([
      base,
      Buffer.alloc(limite - base.byteLength, 0x20),
    ]);
    const passa = Buffer.concat([exato, Buffer.from(' ')]);
    const { id } = await service.criar(esc, [
      { nome: 'exato.xml', conteudo: exato },
      { nome: 'passa.xml', conteudo: passa },
    ]);
    await service.aguardarFila();
    const docs = await lerDocs(esc, id);
    const motivos = docs.map((d) => d.motivo);
    expect(motivos).toEqual(expect.arrayContaining(['ARQUIVO_GRANDE']));
    expect(docs.filter((d) => d.motivo === 'ARQUIVO_GRANDE')).toHaveLength(1);
    expect(docs.find((d) => d.nomeArquivo === 'exato.xml')?.status).not.toBe(
      'rejeitado',
    );
  });

  it('a conferência só fica concluida quando nenhum documento está processando; pendente não bloqueia', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(73), crt: 3 }]);
    let soltar: () => void = () => undefined;
    rtc.comportamento = (op) =>
      new Promise<ResultadoRtc>((resolve) => {
        soltar = () => {
          void padrao(op).then(resolve);
        };
      });
    const { id } = await service.criar(esc, [
      {
        nome: 'a.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(73) }),
      },
      {
        nome: 'b.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(74) }),
      },
    ]);
    await ate(() => rtc.chamadas.length === 1);
    // espera b virar pendente (sem cliente) enquanto a segue calculando
    for (let i = 0; i < 400; i++) {
      const docs = await lerDocs(esc, id);
      if (docs.some((d) => d.status === 'pendente')) break;
      await new Promise((r) => setTimeout(r, 10));
    }
    // b está pendente, a ainda calcula: não conclui
    expect((await lerConf(esc, id)).status).toBe('processando');
    soltar();
    await service.aguardarFila();
    expect((await lerConf(esc, id)).status).toBe('concluida');
    const docs = await lerDocs(esc, id);
    expect(docs.map((d) => d.status).sort()).toEqual(['calculado', 'pendente']);
  });

  it('erro do Prisma que não é P2002 (ex.: P2034) propaga e não vira duplicata', async () => {
    const esc = await criarEscritorio([]);
    const tenant = modulo.get(TenantPrismaService);
    const original = tenant.comEscritorio.bind(tenant);
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    let chamada = 0;
    const espia = jest
      .spyOn(tenant, 'comEscritorio')
      .mockImplementation((e, fn) =>
        ++chamada === 2
          ? Promise.reject(
              new Prisma.PrismaClientKnownRequestError('conflito', {
                code: 'P2034',
                clientVersion: 'teste',
              }),
            )
          : original(e, fn),
      );
    let falhou: unknown;
    try {
      await service.criar(esc, [
        {
          nome: 'a.xml',
          conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(75) }),
        },
      ]);
    } catch (erro) {
      falhou = erro;
    } finally {
      espia.mockRestore();
      log.mockRestore();
    }
    expect(falhou).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    await service.aguardarFila();
  });

  it('arquivo binário rejeitado: a chave é o sha256 dos bytes originais (sem passar por texto)', async () => {
    const esc = await criarEscritorio([]);
    const lixo = Buffer.from([0xff, 0xfe, 0xfd, 0x00, 0x80, 0xc7, 0x01]);
    const { id } = await service.criar(esc, [
      { nome: 'x.bin', conteudo: lixo },
    ]);
    await service.aguardarFila();
    const [doc] = await lerDocs(esc, id);
    expect(doc).toMatchObject({
      status: 'rejeitado',
      xmlOriginal: '',
      hash: sha256(lixo),
      chaveAcesso: `REJEITADO:${sha256(lixo)}`,
    });
  });

  it('reprocessar relê os bytes originais: unidade com acento chega intacta à calculadora', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(76), crt: 3 }]);
    rtc.comportamento = () =>
      Promise.reject(new RtcIndisponivelError('REGIME_REGULAR'));
    const utf = nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(76) })
      .toString('utf8')
      .replace('encoding="UTF-8"', 'encoding="ISO-8859-1"')
      .replace('<uCom>UN</uCom>', '<uCom>CAIXÇ</uCom>');
    const { id } = await service.criar(esc, [
      { nome: 'l1.xml', conteudo: Buffer.from(utf, 'latin1') },
    ]);
    await service.aguardarFila();
    const [falhou] = await lerDocs(esc, id);
    expect(falhou.status).toBe('falha_temporaria');

    rtc.comportamento = async (op) => padrao(op);
    rtc.chamadas = [];
    await service.reprocessar(esc, id, falhou.id);
    await service.aguardarFila();
    expect(rtc.chamadas[0].itens[0].unidade).toBe('CAIXÇ');
  });

  it('exceção fora da calculadora (XML guardado ilegível) marca falha_temporaria e fecha a conferência', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(77), crt: 3 }]);
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const { id } = await service.criar(esc, [
      {
        nome: 'a.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(77) }),
      },
    ]);
    await service.aguardarFila();
    const [doc] = await lerDocs(esc, id);
    // simula corrupção: documento volta a falha_temporaria com XML guardado inválido
    await tenantOwner.comEscritorio(esc, (tx) =>
      tx.documento.update({
        where: { id: doc.id },
        data: {
          status: 'falha_temporaria',
          xmlOriginal: Buffer.from('<lixo').toString('base64'),
        },
      }),
    );
    try {
      await service.reprocessar(esc, id, doc.id);
      await service.aguardarFila();
    } finally {
      log.mockRestore();
    }
    const [depois] = await lerDocs(esc, id);
    expect(depois.status).toBe('falha_temporaria');
    expect((await lerConf(esc, id)).status).toBe('concluida');
  });

  it('dois reprocessamentos simultâneos do mesmo documento: um passa, o outro leva 409', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(78), crt: 3 }]);
    rtc.comportamento = () =>
      Promise.reject(new RtcIndisponivelError('REGIME_REGULAR'));
    const { id } = await service.criar(esc, [
      {
        nome: 'a.xml',
        conteudo: nfe({ chave: chaveDe(proximo()), cnpj: cnpjDe(78) }),
      },
    ]);
    await service.aguardarFila();
    const [falhou] = await lerDocs(esc, id);
    rtc.comportamento = async (op) => padrao(op);
    rtc.chamadas = [];
    const resultados = await Promise.allSettled([
      service.reprocessar(esc, id, falhou.id),
      service.reprocessar(esc, id, falhou.id),
    ]);
    await service.aguardarFila();
    expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejeitado = resultados.find((r) => r.status === 'rejected');
    const erro = (rejeitado as PromiseRejectedResult).reason as ErroApi;
    expect(erro.getStatus()).toBe(409);
    expect(erro.getResponse()).toMatchObject({ codigo: 'ESTADO_INVALIDO' });
    expect(rtc.chamadas).toHaveLength(1);
  });
});

describe('avisos de classificação (só aviso, nunca muda o estado)', () => {
  afterEach(() => {
    rtc.avisos = () => Promise.resolve([]);
    rtc.validacoes = [];
    rtc.comportamento = async (op) => padrao(op);
  });

  const xmlItem = (cnpj: number) =>
    nfe({
      chave: chaveDe(proximo()),
      cnpj: cnpjDe(cnpj),
      itens: [
        {
          numero: 1,
          cst: '200',
          cClassTrib: '200003',
          vBC: '100.00',
          vIBS: '0.10',
          vCBS: '8.80',
        },
      ],
    });

  it('aviso vai para o item e o estado continua ok', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(31), crt: 3 }]);
    rtc.avisos = () => Promise.resolve(['NCM_INCOMPATIVEL']);
    const { id } = await service.criar(esc, [
      { nome: 'a.xml', conteudo: xmlItem(31) },
    ]);
    await service.aguardarFila();
    const [doc] = await lerDocs(esc, id);
    expect(doc.status).toBe('calculado');
    expect(doc.itens[0]).toMatchObject({
      estado: 'ok',
      avisos: ['NCM_INCOMPATIVEL'],
    });
    expect(rtc.validacoes[0]).toMatchObject({ cClassTrib: '200003' });
  });

  it('falha na validação não derruba o documento nem o item', async () => {
    const esc = await criarEscritorio([{ cnpj: cnpjDe(32), crt: 3 }]);
    rtc.avisos = () => Promise.reject(new Error('rede'));
    const { id } = await service.criar(esc, [
      { nome: 'a.xml', conteudo: xmlItem(32) },
    ]);
    await service.aguardarFila();
    const [doc] = await lerDocs(esc, id);
    expect(doc.status).toBe('calculado');
    expect(doc.itens[0]).toMatchObject({ estado: 'ok', avisos: [] });
  });
});
