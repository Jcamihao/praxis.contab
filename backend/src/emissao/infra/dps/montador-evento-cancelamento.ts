import {
  validarDadosEvento,
  CODIGO_EVENTO_CANCELAMENTO,
  DESCRICAO_EVENTO_CANCELAMENTO,
  type DadosEventoCancelamento,
} from '../../dominio/cancelamento';
import type { MontadorEventoCancelamento } from '../../dominio/portas/montador-evento';

// Namespace e leiaute identicos aos da DPS (XSD pedRegEvento_v1.02, mesmo targetNamespace).
const NAMESPACE_NFSE = 'http://www.sped.fazenda.gov.br/nfse';
const VERSAO_LEIAUTE = '1.02';
const VERSAO_APLICATIVO = 'praxis.contab-1';

// Verificado em docs/pesquisa-sefin-nfse.md 5: Id = PRE + chave (50) + codigo do evento (6) = 59.
export function idPedRegEvento(chaveAcesso: string): string {
  return `PRE${chaveAcesso}${CODIGO_EVENTO_CANCELAMENTO}`;
}

export class MontadorEventoCancelamentoNacional implements MontadorEventoCancelamento {
  montar(dados: DadosEventoCancelamento): string {
    validarDadosEvento(dados);
    const id = idPedRegEvento(dados.chaveAcesso);
    const inf = [
      campo('tpAmb', dados.ambiente === 'PRODUCAO' ? '1' : '2'),
      campo('verAplic', VERSAO_APLICATIVO),
      campo('dhEvento', dados.geradoEm),
      campo('CNPJAutor', dados.cnpjPrestador),
      campo('chNFSe', dados.chaveAcesso),
      `<e${CODIGO_EVENTO_CANCELAMENTO}>${
        campo('xDesc', DESCRICAO_EVENTO_CANCELAMENTO) +
        campo('cMotivo', dados.motivoCodigo) +
        campo('xMotivo', dados.justificativa)
      }</e${CODIGO_EVENTO_CANCELAMENTO}>`,
    ].join('');
    return `<pedRegEvento xmlns="${NAMESPACE_NFSE}" versao="${VERSAO_LEIAUTE}"><infPedReg Id="${id}">${inf}</infPedReg></pedRegEvento>`;
  }
}

function campo(nome: string, valor: string): string {
  return `<${nome}>${escaparXml(valor)}</${nome}>`;
}

function escaparXml(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
