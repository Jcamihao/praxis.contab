import { readFileSync } from 'fs';
import { join } from 'path';
import { extrairDocumento } from './importador-xml';
import { XmlRejeitadoError } from './tipos';

// Fixtures são FICTÍCIAS (CNPJ de teste, nomes genéricos). Nunca colocar XML real aqui.
const FIXTURES = join(__dirname, '..', '..', '..', 'test', 'fixtures', 'xml');
const lerTexto = (nome: string): string =>
  readFileSync(join(FIXTURES, nome), 'utf8');
const lerBytes = (nome: string): Buffer => readFileSync(join(FIXTURES, nome));

// Devolve o motivo da rejeição, ou undefined se o XML passou. Outro erro é relançado.
function motivoDe(xml: Buffer): string | undefined {
  try {
    extrairDocumento(xml);
  } catch (erro) {
    if (erro instanceof XmlRejeitadoError) return erro.motivo;
    throw erro;
  }
  return undefined;
}

describe('extrairDocumento: NF-e (layout da nota.xsd e leiauteNFe_v4.00)', () => {
  it('NF-e de saída com CRT 1 e grupo IBS/CBS: extrai cabeçalho, itens e gruposNota', () => {
    const doc = extrairDocumento(lerBytes('nfe-55-saida-simples.xml'));

    expect(doc).toEqual({
      tipo: 'NFE',
      modelo: '55',
      chaveAcesso: '43260311222333000181550010000000011000000011',
      emitenteCnpj: '11222333000181',
      crt: 1,
      tpNF: 1,
      uf: 'RS',
      codigoUf: 43,
      municipio: 4314902,
      dhFatoGerador: '2027-03-10T10:00:00-03:00',
      itens: [
        {
          numero: 1,
          ncm: '10063021',
          cst: '200',
          cClassTrib: '200003',
          baseCalculo: '100.00',
          baseOrigem: 'vBC',
          quantidade: '20.0000',
          unidade: 'KG',
        },
        {
          numero: 2,
          ncm: '22030000',
          cst: '000',
          cClassTrib: '000001',
          baseCalculo: '150.00',
          baseOrigem: 'vBC',
          quantidade: '12.0000',
          unidade: 'LT',
        },
      ],
      gruposNota: {
        1: { vCbs: '8.80', vIbs: '0.10' },
        2: { vCbs: '13.20', vIbs: '0.12', vIs: '15.00' },
      },
    });
  });

  it('regime normal (CRT 3): base vem de gIBSCBS/vBC, não de vProd', () => {
    const doc = extrairDocumento(lerBytes('nfe-55-regime-normal.xml'));

    expect(doc.crt).toBe(3);
    expect(doc.itens[0]).toMatchObject({
      numero: 1,
      ncm: '00000000',
      cst: '200',
      cClassTrib: '200028',
      baseCalculo: '1050.00',
      baseOrigem: 'vBC',
    });
    expect(doc.gruposNota).toEqual({ 1: { vCbs: '92.40', vIbs: '0.52' } });
  });

  it('NF-e sem grupo IBS/CBS: base é vProd e gruposNota fica ausente', () => {
    const doc = extrairDocumento(lerBytes('nfe-sem-ibscbs.xml'));

    expect(doc.itens).toEqual([
      {
        numero: 1,
        ncm: '82019000',
        baseCalculo: '500.00',
        baseOrigem: 'vProd',
        quantidade: '2.0000',
        unidade: 'PC',
      },
    ]);
    expect(doc.gruposNota).toBeUndefined();
  });

  it('NFC-e (modelo 65) é aceita como NFE', () => {
    const doc = extrairDocumento(lerBytes('nfce-65.xml'));

    expect(doc.tipo).toBe('NFE');
    expect(doc.modelo).toBe('65');
  });

  it('nfeProc e NFe puro (sem envelope) são aceitos', () => {
    const envelopado = extrairDocumento(lerBytes('nfe-55-saida-simples.xml'));
    // NFe puro precisa do próprio xmlns: o do nfeProc não herda para o raiz.
    const puro = extrairDocumento(
      Buffer.from(
        lerTexto('nfe-55-saida-simples.xml')
          .replace(/<nfeProc[^>]*>/, '')
          .replace('</nfeProc>', '')
          .replace(/<protNFe[\s\S]*<\/protNFe>/, '')
          .replace('<NFe>', '<NFe xmlns="http://www.portalfiscal.inf.br/nfe">'),
      ),
    );

    expect(puro.chaveAcesso).toBe(envelopado.chaveAcesso);
    expect(puro.itens).toEqual(envelopado.itens);
  });

  it('CNPJ do emitente mantém zeros à esquerda (string, nunca número)', () => {
    const xml = lerTexto('nfe-55-saida-simples.xml').replace(
      '<CNPJ>11222333000181</CNPJ>',
      '<CNPJ>00123456000195</CNPJ>',
    );

    expect(extrairDocumento(Buffer.from(xml)).emitenteCnpj).toBe(
      '00123456000195',
    );
  });

  it('item sem NCM: ncm fica ausente e o item continua extraído', () => {
    const xml = lerTexto('nfe-55-saida-simples.xml').replace(
      '<NCM>10063021</NCM>',
      '',
    );
    const item = extrairDocumento(Buffer.from(xml)).itens[0];

    expect(item.numero).toBe(1);
    expect(item.ncm).toBeUndefined();
    expect(item.nbs).toBeUndefined();
    expect(item.cst).toBe('200');
  });

  it('modelo diferente de 55 e 65 é TIPO_NAO_SUPORTADO', () => {
    const xml = lerTexto('nfe-sem-ibscbs.xml').replace(
      '<mod>55</mod>',
      '<mod>57</mod>',
    );

    expect(motivoDe(Buffer.from(xml))).toBe('TIPO_NAO_SUPORTADO');
  });

  it('nota de entrada (tpNF 0) é TIPO_NAO_SUPORTADO: só saída é aceita', () => {
    const xml = lerTexto('nfe-sem-ibscbs.xml').replace(
      '<tpNF>1</tpNF>',
      '<tpNF>0</tpNF>',
    );

    expect(motivoDe(Buffer.from(xml))).toBe('TIPO_NAO_SUPORTADO');
  });
});

describe('extrairDocumento: NFS-e padrão nacional (nfse/nota.xsd)', () => {
  it('extrai identificador, emitente, município, data de emissão e NBS', () => {
    const doc = extrairDocumento(lerBytes('nfse-nacional.xml'));

    expect(doc).toEqual({
      tipo: 'NFSE',
      modelo: 'NFSE',
      chaveAcesso: 'NFS43051082112345678000195000000000000126110000000011',
      emitenteCnpj: '12345678000195',
      uf: 'RS',
      codigoUf: 43,
      municipio: 4305108,
      dhFatoGerador: '2026-11-10T12:00:00-03:00',
      itens: [
        {
          numero: 1,
          nbs: '115021000',
          cst: '000',
          cClassTrib: '000001',
          baseCalculo: '1000.00',
          baseOrigem: 'vBC',
        },
      ],
    });
  });

  it('sem IBSCBS no nível da nota: base cai no valor do serviço (vServ) com origem vProd', () => {
    const xml = lerTexto('nfse-nacional.xml').replace(
      /\s*<IBSCBS>\s*<cLocalidadeIncid>[\s\S]*?<\/IBSCBS>/,
      '',
    );
    const item = extrairDocumento(Buffer.from(xml)).itens[0];

    expect(item.baseCalculo).toBe('1000.00');
    expect(item.baseOrigem).toBe('vProd');
  });

  it('sem cNBS: nbs fica ausente (quem decide é a Tarefa 6)', () => {
    const xml = lerTexto('nfse-nacional.xml').replace(
      '<cNBS>115021000</cNBS>',
      '',
    );

    expect(extrairDocumento(Buffer.from(xml)).itens[0].nbs).toBeUndefined();
  });
});

describe('extrairDocumento: tipos que não são NF-e nem NFS-e nacional', () => {
  it('XML bem formado de outro tipo (CT-e) é TIPO_NAO_SUPORTADO', () => {
    expect(motivoDe(lerBytes('cte-outro-tipo.xml'))).toBe('TIPO_NAO_SUPORTADO');
  });

  it('XML truncado é XML_INVALIDO', () => {
    const cortado = lerBytes('nfe-55-saida-simples.xml').subarray(0, 400);

    expect(motivoDe(cortado)).toBe('XML_INVALIDO');
  });
});
