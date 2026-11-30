// Entrada do importador: recebe o XML enviado pelo usuário (NÃO CONFIÁVEL) e devolve o documento
// extraído, ou lança XmlRejeitadoError. Função pura: sem banco, sem log.
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { ehObjeto, invalido, tipoNaoSuportado, No } from './campos';
import { extrairNfe } from './nfe.parser';
import { extrairNfseNacional } from './nfse-nacional.parser';
import { DocumentoExtraido, XmlRejeitadoError } from './tipos';

const NS_NFE = 'http://www.portalfiscal.inf.br/nfe';
const NS_NFSE = 'http://www.sped.fazenda.gov.br/nfse';
const TAMANHO_MAXIMO = 5 * 1024 * 1024;
// NF-e e NFS-e reais têm ~10 níveis. 64 deixa folga e corta aninhamento hostil antes de qualquer custo.
const PROFUNDIDADE_MAXIMA = 64;
// Qualquer DOCTYPE ou ENTITY, em qualquer ponto do conteúdo (inclusive dentro de comentário ou CDATA):
// rejeitar por presença evita expansão de entidade, billion laughs e entidade externa (file://, http://).
const DTD_OU_ENTIDADE = /<!\s*(DOCTYPE|ENTITY)/i;

// removeNSPrefix fica desligado de propósito: sem ele o xmlns do elemento raiz some e não dá para
// conferir o namespace. Por isso só documentos com namespace padrão (sem prefixo) são aceitos.
const PARSER = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: false,
  trimValues: true,
  maxNestedTags: PROFUNDIDADE_MAXIMA,
});

export function extrairDocumento(xml: Buffer): DocumentoExtraido {
  // 0. Só bytes. Qualquer outra coisa (string, null, objeto) é entrada inválida, não erro de programa.
  if (!ArrayBuffer.isView(xml)) invalido();

  // 1. Tamanho antes de tocar no conteúdo.
  if (xml.byteLength > TAMANHO_MAXIMO)
    throw new XmlRejeitadoError('ARQUIVO_GRANDE');

  // 2. Decodificação (BOM, UTF-16, encoding declarado) e rejeição de DTD antes de qualquer parse.
  const texto = decodificar(
    Buffer.from(xml.buffer, xml.byteOffset, xml.byteLength),
  );
  if (DTD_OU_ENTIDADE.test(texto)) invalido();

  // 3. Bem formado e um único elemento raiz (o validador aceita dois raízes; conferimos aqui).
  if (XMLValidator.validate(texto) !== true) invalido();
  let arvore: No;
  try {
    arvore = PARSER.parse(texto) as No;
  } catch {
    return invalido();
  }

  const raizes = Object.keys(arvore).filter((chave) => !chave.startsWith('?'));
  if (raizes.length !== 1 || raizes[0].startsWith('#')) invalido();
  const nomeRaiz = raizes[0];
  const raiz = arvore[nomeRaiz];
  if (!ehObjeto(raiz)) invalido();

  // 4. Tipo pela raiz e namespace.
  switch (nomeRaiz) {
    case 'nfeProc':
    case 'NFe':
      if (raiz['@_xmlns'] !== NS_NFE) tipoNaoSuportado();
      return extrairNfe(nomeRaiz === 'nfeProc' ? raiz.NFe : raiz);
    case 'NFSe':
      if (raiz['@_xmlns'] !== NS_NFSE) tipoNaoSuportado();
      return extrairNfseNacional(raiz);
    default:
      return tipoNaoSuportado();
  }
}

// Decodifica os bytes para texto. Encoding não suportado ou bytes inválidos => XML_INVALIDO.
function decodificar(bytes: Buffer): string {
  if (bytes.length === 0) invalido();
  const [b0, b1, b2] = bytes;

  if (b0 === 0xef && b1 === 0xbb && b2 === 0xbf) {
    return decodificarCom(bytes.subarray(3), 'utf-8');
  }
  if (b0 === 0xff && b1 === 0xfe)
    return decodificarUtf16(bytes.subarray(2), 'le');
  if (b0 === 0xfe && b1 === 0xff)
    return decodificarUtf16(bytes.subarray(2), 'be');
  // UTF-16 sem BOM: o '<' do primeiro caractere delata a ordem dos bytes.
  if (b0 === 0x3c && b1 === 0x00) return decodificarUtf16(bytes, 'le');
  if (b0 === 0x00 && b1 === 0x3c) return decodificarUtf16(bytes, 'be');

  return decodificarCom(bytes, encodingDeclarado(bytes));
}

function decodificarUtf16(bytes: Buffer, ordem: 'le' | 'be'): string {
  if (bytes.length % 2 !== 0) invalido();
  const copia = Buffer.from(bytes);
  if (ordem === 'be') copia.swap16();
  return decodificarCom(copia, 'utf-16le');
}

function decodificarCom(bytes: Buffer, codificacao: string): string {
  try {
    // fatal: bytes que não decodificam viram XML_INVALIDO em vez de caractere de substituição.
    return new TextDecoder(codificacao, { fatal: true }).decode(bytes);
  } catch {
    return invalido();
  }
}

// Lê o encoding do prólogo. Sem declaração, UTF-8. Só UTF-8 e ISO-8859-1 são aceitos; outros viram XML_INVALIDO.
// ISO-8859-1 é decodificado como windows-1252 (o TextDecoder do WHATWG trata assim): superset, só muda 0x80-0x9F.
function encodingDeclarado(bytes: Buffer): string {
  const inicio = bytes.subarray(0, 256).toString('latin1');
  const declaracao = /^\s*<\?xml[^>]*?\sencoding\s*=\s*["']([^"']+)["']/i.exec(
    inicio,
  );
  if (!declaracao) return 'utf-8';

  switch (declaracao[1].toLowerCase()) {
    case 'utf-8':
    case 'utf8':
    case 'us-ascii':
      return 'utf-8';
    case 'iso-8859-1':
    case 'iso8859-1':
    case 'latin1':
      return 'iso-8859-1';
    default:
      return invalido();
  }
}
