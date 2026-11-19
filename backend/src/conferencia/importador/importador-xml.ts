// Entrada do importador: recebe o XML enviado pelo usuário (NÃO CONFIÁVEL) e devolve o documento
// extraído, ou lança XmlRejeitadoError. Função pura: sem banco, sem log.
import { XMLParser } from 'fast-xml-parser';
import { ehObjeto, invalido, tipoNaoSuportado, No } from './campos';
import { extrairNfe } from './nfe.parser';
import { extrairNfseNacional } from './nfse-nacional.parser';
import { DocumentoExtraido } from './tipos';

const NS_NFE = 'http://www.portalfiscal.inf.br/nfe';
const NS_NFSE = 'http://www.sped.fazenda.gov.br/nfse';

// removeNSPrefix fica desligado de propósito: sem ele o xmlns do elemento raiz some e não dá para
// conferir o namespace. Por isso só documentos com namespace padrão (sem prefixo) são aceitos.
const PARSER = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: false,
  trimValues: true,
});

export function extrairDocumento(xml: Buffer): DocumentoExtraido {
  const arvore = PARSER.parse(xml.toString('utf8')) as No;

  const raizes = Object.keys(arvore).filter((chave) => !chave.startsWith('?'));
  if (raizes.length !== 1) invalido();
  const nomeRaiz = raizes[0];
  const raiz = arvore[nomeRaiz];
  if (!ehObjeto(raiz)) invalido();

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
