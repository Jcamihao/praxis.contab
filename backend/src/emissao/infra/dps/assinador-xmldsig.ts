import * as forge from 'node-forge';
import { SignedXml } from 'xml-crypto';
import { AssinaturaFalhou } from '../../dominio/erros';
import type { AssinadorXml } from '../../dominio/portas/assinador-xml';
import type {
  CofreCertificados,
  MaterialCertificado,
} from '../certificados/cofre-certificados';
import { abrirTitularPfx, type TitularPfx } from '../certificados/leitor-pfx';

export type ConfigAssinatura = {
  assinatura: string;
  digest: string;
  canonicalizacao: string;
};

// Nao verificado, ver pesquisa-sefin-nfse.md 2.2. Trocar aqui, nunca no codigo de assinatura.
export const CONFIG_ASSINATURA_PADRAO: ConfigAssinatura = {
  assinatura: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
  digest: 'http://www.w3.org/2001/04/xmlenc#sha256',
  canonicalizacao: 'http://www.w3.org/2001/10/xml-exc-c14n#',
};

const TRANSFORM_ENVELOPED =
  'http://www.w3.org/2000/09/xmldsig#enveloped-signature';

// Elemento assinado: infDPS na emissao, infPedReg no evento. Mesma receita, XPath so muda o nome.
type Alvo = { nome: string; xpath: string; id: RegExp; abertura: RegExp };
const ALVOS: Alvo[] = [
  {
    nome: 'infDPS',
    xpath: "//*[local-name(.)='infDPS']",
    id: /<(?:\w+:)?infDPS\b[^>]*?\sId="([^"]+)"/,
    abertura: /<(?:\w+:)?infDPS\b/g,
  },
  {
    nome: 'infPedReg',
    xpath: "//*[local-name(.)='infPedReg']",
    id: /<(?:\w+:)?infPedReg\b[^>]*?\sId="([^"]+)"/,
    abertura: /<(?:\w+:)?infPedReg\b/g,
  },
];
// A DPS do montador nunca traz DTD, comentario nem CDATA: entrada com isso e hostil ou corrompida.
const CONSTRUCAO_PROIBIDA = /<!(?:DOCTYPE|--|\[CDATA\[)/i;

export class AssinadorXmlDsig implements AssinadorXml {
  constructor(
    private readonly cofre: CofreCertificados,
    private readonly config: ConfigAssinatura = CONFIG_ASSINATURA_PADRAO,
  ) {}

  async assinar(
    xml: string,
    escritorioId: string,
    clienteId: string,
  ): Promise<string> {
    const { alvo, id } = alvoDoXml(xml);
    const material = await this.cofre.abrir(escritorioId, clienteId);
    try {
      return assinarComMaterial(xml, alvo, id, material, this.config);
    } catch {
      // Causa original pode trazer senha ou trecho de chave: nunca repassada.
      throw new AssinaturaFalhou();
    } finally {
      material.limpar();
    }
  }
}

// Exactly um dos alvos presentes: XML com os dois (ou nenhum) e hostil ou corrompido.
function alvoDoXml(xml: string): { alvo: Alvo; id: string } {
  if (CONSTRUCAO_PROIBIDA.test(xml)) throw new AssinaturaFalhou();
  const presentes = ALVOS.filter(
    (alvo) => (xml.match(alvo.abertura) ?? []).length === 1,
  );
  if (presentes.length !== 1) throw new AssinaturaFalhou();
  const alvo = presentes[0];
  const id = alvo.id.exec(xml)?.[1];
  if (id === undefined) throw new AssinaturaFalhou();
  return { alvo, id };
}

function assinarComMaterial(
  xml: string,
  alvo: Alvo,
  id: string,
  material: MaterialCertificado,
  config: ConfigAssinatura,
): string {
  const titular = abrirTitularPfx(material.pfx, material.senha);
  return assinarComTitular(xml, alvo, id, titular, config);
}

function assinarComTitular(
  xml: string,
  alvo: Alvo,
  id: string,
  titular: TitularPfx,
  config: ConfigAssinatura,
): string {
  const sig = new SignedXml({
    privateKey: forge.pki.privateKeyToPem(titular.chave),
    publicCert: forge.pki.certificateToPem(titular.certificado),
    signatureAlgorithm: config.assinatura,
    canonicalizationAlgorithm: config.canonicalizacao,
  });
  sig.addReference({
    xpath: alvo.xpath,
    uri: `#${id}`,
    digestAlgorithm: config.digest,
    transforms: [TRANSFORM_ENVELOPED, config.canonicalizacao],
  });
  sig.computeSignature(xml, {
    location: { reference: alvo.xpath, action: 'after' },
  });
  return sig.getSignedXml();
}
