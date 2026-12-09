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
      baseNfse: {
        valorServico: '1000.00',
        descontoIncondicional: undefined,
        vCalcReeRepRes: undefined,
        iss: undefined,
        pis: undefined,
        cofins: undefined,
      },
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

  it('nota oficial da Receita: lê os campos da base do IBS/CBS nos caminhos do XSD', () => {
    const doc = extrairDocumento(lerBytes('nfse-oficial-receita.xml'));

    expect(doc.baseNfse).toEqual({
      valorServico: '1000.00',
      descontoIncondicional: undefined,
      vCalcReeRepRes: '0.00',
      iss: '50.00',
      pis: undefined,
      cofins: undefined,
    });
    expect(doc.itens[0].baseCalculo).toBe('950.00');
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

// ---------------------------------------------------------------------------
// Defesas contra entrada hostil. Cada caso tem um teste; os grandes são gerados em memória.
// ---------------------------------------------------------------------------

const SIMPLES = lerTexto('nfe-55-saida-simples.xml');
const TAMANHO_MAXIMO = 5 * 1024 * 1024;

// Insere um comentário grande dentro do nfeProc até o arquivo ter exatamente `alvo` bytes.
function comTamanho(alvo: number): Buffer {
  const base = Buffer.byteLength(SIMPLES, 'utf8');
  const enchimento = 'x'.repeat(alvo - base - '<!---->'.length);
  return Buffer.from(
    SIMPLES.replace('</nfeProc>', `<!--${enchimento}--></nfeProc>`),
    'utf8',
  );
}

function comItens(quantidade: number): Buffer {
  const det = (n: number) =>
    `<det nItem="${n}"><prod><cProd>${n}</cProd><NCM>10063021</NCM><uCom>UN</uCom><qCom>1.0000</qCom><vProd>1.00</vProd></prod></det>`;
  const itens = Array.from({ length: quantidade }, (_, i) => det(i + 1)).join(
    '',
  );
  return Buffer.from(
    SIMPLES.replace(
      /<det nItem[\s\S]*<\/det>\s*<\/infNFe>/,
      `${itens}</infNFe>`,
    ),
    'utf8',
  );
}

describe('extrairDocumento: limite de tamanho (checado antes de qualquer parse)', () => {
  it('arquivo de exatamente 5 MB passa', () => {
    const xml = comTamanho(TAMANHO_MAXIMO);

    expect(xml.length).toBe(TAMANHO_MAXIMO);
    expect(() => extrairDocumento(xml)).not.toThrow();
  });

  it('arquivo de 5 MB + 1 byte é ARQUIVO_GRANDE', () => {
    expect(motivoDe(comTamanho(TAMANHO_MAXIMO + 1))).toBe('ARQUIVO_GRANDE');
  });

  it('arquivo grande demais é rejeitado mesmo sem ser XML (não chega a parsear)', () => {
    expect(motivoDe(Buffer.alloc(TAMANHO_MAXIMO + 1, 0x41))).toBe(
      'ARQUIVO_GRANDE',
    );
  });
});

describe('extrairDocumento: DOCTYPE e ENTITY', () => {
  it('DOCTYPE com entidade externa (file://) é XML_INVALIDO', () => {
    expect(motivoDe(lerBytes('doctype-entidade-externa.xml'))).toBe(
      'XML_INVALIDO',
    );
  });

  it('billion laughs é XML_INVALIDO em tempo limitado (< 15 s)', () => {
    const inicio = Date.now();
    const motivo = motivoDe(lerBytes('billion-laughs.xml'));

    expect(motivo).toBe('XML_INVALIDO');
    expect(Date.now() - inicio).toBeLessThan(15000);
  });

  it('ENTITY dentro de comentário ainda conta: rejeição é por presença no conteúdo', () => {
    const xml = SIMPLES.replace('<emit>', '<!-- <!ENTITY a "b"> --><emit>');

    expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
  });

  it('DOCTYPE em UTF-8 com BOM é XML_INVALIDO', () => {
    const xml = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      lerBytes('doctype-entidade-externa.xml'),
    ]);

    expect(motivoDe(xml)).toBe('XML_INVALIDO');
  });

  it('DOCTYPE em UTF-16LE com BOM é XML_INVALIDO', () => {
    const xml = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from(lerTexto('doctype-entidade-externa.xml'), 'utf16le'),
    ]);

    expect(motivoDe(xml)).toBe('XML_INVALIDO');
  });

  it('DOCTYPE em UTF-16BE com BOM é XML_INVALIDO', () => {
    const be = Buffer.from(lerTexto('doctype-entidade-externa.xml'), 'utf16le');
    be.swap16();
    const xml = Buffer.concat([Buffer.from([0xfe, 0xff]), be]);

    expect(motivoDe(xml)).toBe('XML_INVALIDO');
  });
});

describe('extrairDocumento: profundidade e quantidade', () => {
  it('aninhamento de 10000 níveis é XML_INVALIDO, sem estourar a pilha', () => {
    const profundo = '<x>'.repeat(10000) + '</x>'.repeat(10000);
    const xml = SIMPLES.replace('<emit>', `<emit>${profundo}`);

    expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
  });

  it('5000 itens (det) processam sem estourar e em tempo razoável', () => {
    const xml = comItens(5000);
    const inicio = Date.now();
    const doc = extrairDocumento(xml);

    expect(doc.itens).toHaveLength(5000);
    expect(doc.itens[4999]).toMatchObject({ numero: 5000, ncm: '10063021' });
    expect(Date.now() - inicio).toBeLessThan(15000);
  });

  it('nItem repetido é XML_INVALIDO', () => {
    const xml = SIMPLES.replace('<det nItem="2">', '<det nItem="1">');

    expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
  });
});

describe('extrairDocumento: encoding', () => {
  it('BOM UTF-8 é aceito', () => {
    const xml = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      lerBytes('nfe-55-saida-simples.xml'),
    ]);

    expect(extrairDocumento(xml).emitenteCnpj).toBe('11222333000181');
  });

  it('ISO-8859-1 declarado: acentos decodificam e a extração segue', () => {
    const xml = Buffer.from(
      SIMPLES.replace('encoding="UTF-8"', 'encoding="ISO-8859-1"').replace(
        'EMPRESA FICTICIA ALFA LTDA',
        'JOSÉ FICTÍCIO LTDA',
      ),
      'latin1',
    );

    expect(extrairDocumento(xml).emitenteCnpj).toBe('11222333000181');
  });

  it('encoding declarado desconhecido é XML_INVALIDO (rejeição explícita)', () => {
    const xml = SIMPLES.replace('encoding="UTF-8"', 'encoding="SHIFT_JIS"');

    expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
  });

  it('UTF-16LE com BOM é aceito', () => {
    const xml = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from(SIMPLES.replace('UTF-8', 'UTF-16'), 'utf16le'),
    ]);

    expect(extrairDocumento(xml).itens).toHaveLength(2);
  });

  it('UTF-8 inválido (byte solto) é XML_INVALIDO', () => {
    const bytes = Buffer.from(SIMPLES, 'utf8');
    const pos = bytes.indexOf('ARROZ');
    bytes[pos] = 0xff;

    expect(motivoDe(bytes)).toBe('XML_INVALIDO');
  });
});

describe('extrairDocumento: entrada malformada e campos ambíguos', () => {
  it.each([
    ['vazio', Buffer.alloc(0)],
    ['texto que não é XML', Buffer.from('isto não é um xml', 'utf8')],
    ['binário', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0xfe])],
    ['dois elementos raiz', Buffer.from(`${SIMPLES}<outra/>`, 'utf8')],
    ['texto solto antes da raiz', Buffer.from(`lixo${SIMPLES}`, 'utf8')],
  ])('%s é XML_INVALIDO', (_nome, xml) => {
    expect(motivoDe(xml)).toBe('XML_INVALIDO');
  });

  it('CRT repetido é XML_INVALIDO (não escolhe um dos dois)', () => {
    const xml = SIMPLES.replace('<CRT>1</CRT>', '<CRT>1</CRT><CRT>3</CRT>');

    expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
  });

  it('CRT com atributo (elemento onde se espera texto) é XML_INVALIDO', () => {
    const xml = SIMPLES.replace('<CRT>1</CRT>', '<CRT x="1">1</CRT>');

    expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
  });

  it('valor monetário em notação científica é XML_INVALIDO (string decimal só)', () => {
    const xml = SIMPLES.replace('<vIBS>0.10</vIBS>', '<vIBS>1e3</vIBS>');

    expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
  });

  it('chave NF-e com 43 dígitos é XML_INVALIDO', () => {
    const xml = SIMPLES.replace(
      'NFe43260311222333000181550010000000011000000011',
      'NFe4326031122233300018155001000000001100000001',
    );

    expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
  });

  it('CNPJ com 13 dígitos é XML_INVALIDO', () => {
    const xml = SIMPLES.replace(
      '<CNPJ>11222333000181</CNPJ>',
      '<CNPJ>1122233300018</CNPJ>',
    );

    expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
  });

  it('emitente só com CPF é TIPO_NAO_SUPORTADO (fora do escopo CNPJ)', () => {
    const xml = SIMPLES.replace(
      '<CNPJ>11222333000181</CNPJ>',
      '<CPF>12345678901</CPF>',
    );

    expect(motivoDe(Buffer.from(xml))).toBe('TIPO_NAO_SUPORTADO');
  });

  it('NFe com namespace errado ou ausente é TIPO_NAO_SUPORTADO', () => {
    const semNs = SIMPLES.replace(
      ' xmlns="http://www.portalfiscal.inf.br/nfe"',
      '',
    );

    expect(motivoDe(Buffer.from(semNs))).toBe('TIPO_NAO_SUPORTADO');
  });

  it('nome de elemento perigoso (constructor, __proto__) é XML_INVALIDO: o parser recusa por prototype pollution', () => {
    for (const tag of ['constructor', '__proto__']) {
      const xml = SIMPLES.replace('<emit>', `<emit><${tag}>x</${tag}>`);

      expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
    }
  });

  it('mensagem de erro não traz trecho do XML nem CNPJ', () => {
    const xml = SIMPLES.replace(
      '<CRT>1</CRT>',
      '<CRT>1</CRT><CRT>3</CRT>',
    ).replace(
      '<CNPJ>11222333000181</CNPJ>',
      '<CNPJ>11222333000181</CNPJ><CNPJ>x</CNPJ>',
    );
    let mensagem = '';
    try {
      extrairDocumento(Buffer.from(xml));
    } catch (erro) {
      mensagem = (erro as Error).message;
    }

    expect(mensagem).not.toBe('');
    expect(mensagem).not.toMatch(/[<>]/);
    expect(mensagem).not.toContain('11222333000181');
  });
});

// ---------------------------------------------------------------------------
// Revisão da Tarefa 5: entradas hostis adicionais e campos conforme o XSD.
// ---------------------------------------------------------------------------

const utf16le = (texto: string, bom = true): Buffer =>
  Buffer.concat([
    bom ? Buffer.from([0xff, 0xfe]) : Buffer.alloc(0),
    Buffer.from(texto, 'utf16le'),
  ]);
const utf16be = (texto: string, bom = true): Buffer => {
  const bytes = Buffer.from(texto, 'utf16le');
  bytes.swap16();
  return Buffer.concat([
    bom ? Buffer.from([0xfe, 0xff]) : Buffer.alloc(0),
    bytes,
  ]);
};
// Insere um texto logo depois do prólogo (<?xml ...?>) da NF-e simples.
const aposProlog = (inserido: string): string =>
  SIMPLES.replace(/^(<\?xml[^>]*\?>)/, `$1${inserido}`);

describe('extrairDocumento: DOCTYPE escondido (revisão)', () => {
  it.each([
    ['minúsculas', '<!doctype a>'],
    ['caixa mista', '<!DocType a>'],
    ['espaço depois do <!', '<!   DOCTYPE a>'],
    ['ENTITY solta em minúsculas', '<!entity x "y">'],
  ])('DOCTYPE/ENTITY %s é XML_INVALIDO', (_nome, dtd) => {
    expect(motivoDe(Buffer.from(aposProlog(dtd)))).toBe('XML_INVALIDO');
  });

  it('DOCTYPE dentro de CDATA é XML_INVALIDO (rejeição por presença)', () => {
    const xml = SIMPLES.replace(
      '<emit>',
      '<emit><x><![CDATA[<!DOCTYPE a>]]></x>',
    );

    expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
  });

  it.each([
    ['UTF-16LE sem BOM', utf16le(aposProlog('<!DOCTYPE a>'), false)],
    ['UTF-16BE sem BOM', utf16be(aposProlog('<!DOCTYPE a>'), false)],
    [
      'UTF-16LE com BOM e comentário',
      utf16le(aposProlog('<!-- <!ENTITY a "b"> -->')),
    ],
  ])('DOCTYPE em %s é XML_INVALIDO', (_nome, xml) => {
    expect(motivoDe(xml)).toBe('XML_INVALIDO');
  });

  it('UTF-16 sem BOM e sem DOCTYPE é aceito (a decodificação não depende de BOM)', () => {
    expect(extrairDocumento(utf16le(SIMPLES, false)).itens).toHaveLength(2);
    expect(extrairDocumento(utf16be(SIMPLES, false)).itens).toHaveLength(2);
  });

  it('UTF-7 declarado ou disfarçado é XML_INVALIDO', () => {
    expect(motivoDe(Buffer.from(SIMPLES.replace('UTF-8', 'UTF-7')))).toBe(
      'XML_INVALIDO',
    );
    expect(motivoDe(Buffer.from('+ADwAIQ-DOCTYPE a+AD4-' + SIMPLES))).toBe(
      'XML_INVALIDO',
    );
  });

  it('DOCTYPE partido por byte nulo é XML_INVALIDO', () => {
    const xml = SIMPLES.replace('<emit>', '<!DOC\0TYPE a><emit>');

    expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
  });

  it('entidade externa http:// e expansão quadrática são XML_INVALIDO em tempo limitado (< 15 s)', () => {
    const http = aposProlog(
      '<!DOCTYPE a [<!ENTITY x SYSTEM "http://127.0.0.1:1/">]>',
    );
    const quadratico = aposProlog(
      `<!DOCTYPE q [<!ENTITY a "${'x'.repeat(50000)}">]>`,
    ).replace('<NCM>10063021</NCM>', `<NCM>${'&a;'.repeat(50000)}</NCM>`);
    const inicio = Date.now();

    expect(motivoDe(Buffer.from(http))).toBe('XML_INVALIDO');
    expect(motivoDe(Buffer.from(quadratico))).toBe('XML_INVALIDO');
    expect(Date.now() - inicio).toBeLessThan(15000);
  });
});

describe('extrairDocumento: tamanho antes de decodificar (revisão)', () => {
  it('5 MB + 1 de bytes que nem decodificam é ARQUIVO_GRANDE, não XML_INVALIDO', () => {
    // Se o limite fosse checado depois da decodificação, o motivo seria XML_INVALIDO.
    expect(motivoDe(Buffer.alloc(TAMANHO_MAXIMO + 1, 0xff))).toBe(
      'ARQUIVO_GRANDE',
    );
  });

  it('o limite conta bytes, não caracteres: UTF-16 com 5 MB + 2 bytes é ARQUIVO_GRANDE', () => {
    const texto = SIMPLES.replace(
      '</nfeProc>',
      `<!--${'x'.repeat(TAMANHO_MAXIMO / 2)}--></nfeProc>`,
    );

    expect(motivoDe(utf16le(texto))).toBe('ARQUIVO_GRANDE');
  });

  it('texto de 5 MB num único nó é limitado: rejeita o campo sem estourar', () => {
    const xml = SIMPLES.replace(
      '<NCM>10063021</NCM>',
      `<NCM>${'1'.repeat(5_000_000)}</NCM>`,
    );
    const inicio = Date.now();

    expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
    expect(Date.now() - inicio).toBeLessThan(15000);
  });
});

describe('extrairDocumento: profundidade, largura e itens (revisão)', () => {
  it('aninhamento de 100000 e de 1 milhão de níveis abertos é XML_INVALIDO em tempo limitado', () => {
    for (const niveis of [100_000, 1_000_000]) {
      const xml = SIMPLES.replace('<emit>', `<emit>${'<x>'.repeat(niveis)}`);
      const inicio = Date.now();

      expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
      expect(Date.now() - inicio).toBeLessThan(15000);
    }
  });

  it('aninhamento balanceado enorme dentro do limite de 5 MB é XML_INVALIDO', () => {
    const niveis = 700_000;
    const xml =
      '<NFe xmlns="http://www.portalfiscal.inf.br/nfe">' +
      '<a>'.repeat(niveis) +
      '</a>'.repeat(niveis) +
      '</NFe>';

    expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
  });

  it('nItem não numérico, zero, com zero à esquerda, negativo, científico ou gigante é XML_INVALIDO', () => {
    for (const nItem of [
      'abc',
      '0',
      '01',
      '-1',
      '1e3',
      '99999999999999999999',
    ]) {
      const xml = SIMPLES.replace('<det nItem="1">', `<det nItem="${nItem}">`);

      expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
    }
  });

  it('9999 itens (maior nItem aceito) processam', () => {
    const doc = extrairDocumento(comItens(9999));

    expect(doc.itens).toHaveLength(9999);
    expect(doc.itens[9998].numero).toBe(9999);
  });

  it('grupo IBSCBS duplicado no mesmo item é XML_INVALIDO', () => {
    const xml = SIMPLES.replace(
      /<IBSCBS>[\s\S]*?<\/IBSCBS>/,
      (grupo) => grupo + grupo,
    );

    expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
  });

  it('inundação de atributos num elemento processa sem estourar', () => {
    const atributos = Array.from({ length: 50_000 }, (_, i) => `a${i}="v"`);
    const xml = SIMPLES.replace('<emit>', `<emit ${atributos.join(' ')}>`);
    const inicio = Date.now();

    expect(extrairDocumento(Buffer.from(xml)).itens).toHaveLength(2);
    expect(Date.now() - inicio).toBeLessThan(15000);
  });

  it('atributo repetido é XML_INVALIDO', () => {
    const xml = SIMPLES.replace('<emit>', '<emit a="1" a="2">');

    expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
  });
});

describe('extrairDocumento: nomes perigosos e campos (revisão)', () => {
  it('atributo __proto__/constructor/prototype não polui Object.prototype nem afeta a extração', () => {
    const xml = SIMPLES.replace(
      '<emit>',
      '<emit __proto__="x" constructor="y" prototype="z">',
    );

    expect(extrairDocumento(Buffer.from(xml)).itens).toHaveLength(2);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it.each(['__proto__', 'constructor', 'prototype'])(
    'elemento <%s> com filhos dentro de det é XML_INVALIDO e não polui',
    (nome) => {
      const xml = SIMPLES.replace(
        '</prod>',
        `</prod><${nome}><polluted>1</polluted></${nome}>`,
      );

      expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    },
  );

  it('elementos com nome de método de Object (toString, hasOwnProperty) são ignorados', () => {
    const xml = SIMPLES.replace(
      '</prod>',
      '</prod><hasOwnProperty>x</hasOwnProperty><toString>y</toString>',
    );

    expect(extrairDocumento(Buffer.from(xml)).itens).toHaveLength(2);
  });

  it('raiz com nome perigoso é XML_INVALIDO', () => {
    for (const raiz of ['__proto__', 'constructor', 'toString']) {
      expect(motivoDe(Buffer.from(`<${raiz} xmlns="x"/>`))).not.toBeUndefined();
    }
  });

  it('assinatura (Signature) mal formada ou qualquer irmão desconhecido é ignorado', () => {
    const xml = SIMPLES.replace(
      '</infNFe>',
      '</infNFe><Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo><x/></SignedInfo></Signature>',
    );

    expect(extrairDocumento(Buffer.from(xml)).itens).toHaveLength(2);
  });

  it('NF-e com prefixo de namespace (n:NFe) é TIPO_NAO_SUPORTADO (limitação documentada)', () => {
    const xml = SIMPLES.replace(/<(\/?)(nfeProc|NFe)/g, '<$1n:$2').replace(
      ' xmlns=',
      ' xmlns:n=',
    );

    expect(motivoDe(Buffer.from(xml))).toBe('TIPO_NAO_SUPORTADO');
  });

  it('dois NFe dentro do nfeProc é XML_INVALIDO', () => {
    const nfe = /<NFe[\s\S]*<\/NFe>/.exec(SIMPLES)?.[0] ?? '';
    const xml = SIMPLES.replace('</nfeProc>', `${nfe}</nfeProc>`);

    expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
  });

  it('nfeProc sem NFe, ou com NFe só texto, é XML_INVALIDO', () => {
    const ns = 'xmlns="http://www.portalfiscal.inf.br/nfe"';

    expect(motivoDe(Buffer.from(`<nfeProc ${ns}/>`))).toBe('XML_INVALIDO');
    expect(motivoDe(Buffer.from(`<nfeProc ${ns}><NFe>x</NFe></nfeProc>`))).toBe(
      'XML_INVALIDO',
    );
  });

  it('NCM de 2 dígitos (capítulo) é aceito, como no XSD', () => {
    const xml = SIMPLES.replace('<NCM>10063021</NCM>', '<NCM>00</NCM>');

    expect(extrairDocumento(Buffer.from(xml)).itens[0].ncm).toBe('00');
  });

  it('NCM com 3 a 7 ou 9 dígitos é XML_INVALIDO', () => {
    for (const ncm of ['100', '1006302', '100630211']) {
      const xml = SIMPLES.replace('<NCM>10063021</NCM>', `<NCM>${ncm}</NCM>`);

      expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
    }
  });

  it('CRT 4 (MEI, válido no XSD mas fora do contrato 1/2/3) é TIPO_NAO_SUPORTADO; CRT 5 é XML_INVALIDO', () => {
    const com = (crt: string) =>
      Buffer.from(SIMPLES.replace('<CRT>1</CRT>', `<CRT>${crt}</CRT>`));

    expect(motivoDe(com('4'))).toBe('TIPO_NAO_SUPORTADO');
    expect(motivoDe(com('5'))).toBe('XML_INVALIDO');
  });

  it('CRT 2 e 3 são extraídos como number', () => {
    const com = (crt: string) =>
      extrairDocumento(
        Buffer.from(SIMPLES.replace('<CRT>1</CRT>', `<CRT>${crt}</CRT>`)),
      ).crt;

    expect(com('2')).toBe(2);
    expect(com('3')).toBe(3);
  });

  it('unidade com caractere de controle ou longa demais é XML_INVALIDO', () => {
    for (const uCom of ['K\u0001G', 'K\x1bG', 'ABCDEFG']) {
      const xml = SIMPLES.replace('<uCom>KG</uCom>', `<uCom>${uCom}</uCom>`);

      expect(motivoDe(Buffer.from(xml))).toBe('XML_INVALIDO');
    }
  });

  it('data de emissão sai como texto com o offset original, sem converter fuso', () => {
    const xml = SIMPLES.replace(
      /<dhEmi>[^<]*<\/dhEmi>/,
      '<dhEmi>2027-03-10T23:30:00-05:00</dhEmi>',
    );

    expect(extrairDocumento(Buffer.from(xml)).dhFatoGerador).toBe(
      '2027-03-10T23:30:00-05:00',
    );
  });
});

describe('extrairDocumento: entrada que não é Buffer válido (revisão)', () => {
  it.each([
    ['string', 'texto'],
    ['null', null],
    ['undefined', undefined],
    ['objeto', {}],
    ['número', 42],
  ])('%s é XML_INVALIDO, não TypeError', (_nome, entrada) => {
    expect(motivoDe(entrada as Buffer)).toBe('XML_INVALIDO');
  });

  it('Uint8Array com os mesmos bytes é aceito', () => {
    const bytes = new Uint8Array(Buffer.from(SIMPLES));

    expect(extrairDocumento(bytes as unknown as Buffer).itens).toHaveLength(2);
  });

  it.each([
    ['só espaços', Buffer.from('   \n\t ')],
    ['só BOM UTF-8', Buffer.from([0xef, 0xbb, 0xbf])],
    ['só BOM UTF-16LE', Buffer.from([0xff, 0xfe])],
    ['só BOM UTF-16BE', Buffer.from([0xfe, 0xff])],
    ['um byte', Buffer.from('<')],
    ['só prólogo', Buffer.from('<?xml version="1.0"?>')],
    ['só comentário', Buffer.from('<!-- x -->')],
    [
      'raiz NFe vazia',
      Buffer.from('<NFe xmlns="http://www.portalfiscal.inf.br/nfe"/>'),
    ],
    ['gzip', Buffer.from([0x1f, 0x8b, 0x08, 0, 0, 0, 0, 0, 0, 3, 0xaa, 0xbb])],
  ])('%s é XML_INVALIDO', (_nome, xml) => {
    expect(motivoDe(xml)).toBe('XML_INVALIDO');
  });

  it('encoding declarado que não bate com os bytes (latin-1 declarado, UTF-8 real) não quebra; (UTF-8 declarado, latin-1 real) é XML_INVALIDO', () => {
    const comAcento = SIMPLES.replace('ARROZ', 'ARRÓZ');

    expect(
      extrairDocumento(
        Buffer.from(comAcento.replace('UTF-8', 'ISO-8859-1'), 'utf8'),
      ).itens,
    ).toHaveLength(2);
    expect(motivoDe(Buffer.from(comAcento, 'latin1'))).toBe('XML_INVALIDO');
  });
});

describe('extrairDocumento: nenhuma mensagem de erro traz conteúdo (revisão)', () => {
  it('todas as rejeições usam mensagem fixa sem trecho do XML, CNPJ ou caminho', () => {
    const entradas: Buffer[] = [
      lerBytes('cte-outro-tipo.xml'),
      lerBytes('billion-laughs.xml'),
      lerBytes('doctype-entidade-externa.xml'),
      Buffer.from(SIMPLES.replace('<NCM>10063021</NCM>', '<NCM>SEGREDO</NCM>')),
      Buffer.from(SIMPLES.replace('<CRT>1</CRT>', '<CRT>4</CRT>')),
      Buffer.alloc(TAMANHO_MAXIMO + 1, 0x41),
    ];
    for (const entrada of entradas) {
      let erro: unknown;
      try {
        extrairDocumento(entrada);
      } catch (e) {
        erro = e;
      }
      expect(erro).toBeInstanceOf(XmlRejeitadoError);
      const mensagem = (erro as Error).message;
      expect(mensagem).not.toMatch(/[<>]|\/etc|\/home|file:|SEGREDO|\d{8}/);
      expect((erro as Error & { cause?: unknown }).cause).toBeUndefined();
    }
  });
});
