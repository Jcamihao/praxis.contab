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
const XPATH_INF_DPS = "//*[local-name(.)='infDPS']";
const ID_INF_DPS = /<(?:\w+:)?infDPS\b[^>]*?\sId="([^"]+)"/;
const ABERTURA_INF_DPS = /<(?:\w+:)?infDPS\b/g;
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
    const id = idDoInfDps(xml);
    const material = await this.cofre.abrir(escritorioId, clienteId);
    try {
      return assinarComMaterial(xml, id, material, this.config);
    } catch {
      // Causa original pode trazer senha ou trecho de chave: nunca repassada.
      throw new AssinaturaFalhou();
    } finally {
      material.limpar();
    }
  }
}

function idDoInfDps(xml: string): string {
  if (CONSTRUCAO_PROIBIDA.test(xml)) throw new AssinaturaFalhou();
  if ((xml.match(ABERTURA_INF_DPS) ?? []).length !== 1) {
    throw new AssinaturaFalhou();
  }
  const id = ID_INF_DPS.exec(xml)?.[1];
  if (id === undefined) throw new AssinaturaFalhou();
  return id;
}

function assinarComMaterial(
  xml: string,
  id: string,
  material: MaterialCertificado,
  config: ConfigAssinatura,
): string {
  const titular = abrirTitularPfx(material.pfx, material.senha);
  return assinarComTitular(xml, id, titular, config);
}

function assinarComTitular(
  xml: string,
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
    xpath: XPATH_INF_DPS,
    uri: `#${id}`,
    digestAlgorithm: config.digest,
    transforms: [TRANSFORM_ENVELOPED, config.canonicalizacao],
  });
  sig.computeSignature(xml, {
    location: { reference: XPATH_INF_DPS, action: 'after' },
  });
  return sig.getSignedXml();
}
