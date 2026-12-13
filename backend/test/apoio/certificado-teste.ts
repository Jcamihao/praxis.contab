// Gera PFX autoassinado na hora (node-forge). Nenhum certificado real entra no repositorio.
import { randomBytes } from 'crypto';
import * as forge from 'node-forge';

const OID_CNPJ_TITULAR = '2.16.76.1.3.3';
const ANO_MS = 365 * 24 * 60 * 60 * 1000;

export type OpcoesPfx = {
  senha: string;
  titular?: string;
  cnpj?: string;
  // true: CNPJ so no CN "NOME:CNPJ" (fallback); false/omitido: CNPJ em subjectAltName otherName.
  cnpjNoCn?: boolean;
  validoDe?: Date;
  validoAte?: Date;
  // true: junta ao PFX um certificado de AC (sem CNPJ) ANTES do certificado do titular.
  cadeiaAntes?: boolean;
  // true: PFX so com certificado, sem chave privada.
  semChave?: boolean;
};

let chaves: forge.pki.rsa.KeyPair | undefined;
function parDeChaves(): forge.pki.rsa.KeyPair {
  chaves ??= forge.pki.rsa.generateKeyPair(2048);
  return chaves;
}

function otherNameCnpj(cnpj: string): forge.asn1.Asn1 {
  const oid = forge.asn1.create(
    forge.asn1.Class.UNIVERSAL,
    forge.asn1.Type.OID,
    false,
    forge.asn1.oidToDer(OID_CNPJ_TITULAR).getBytes(),
  );
  const valor = forge.asn1.create(forge.asn1.Class.CONTEXT_SPECIFIC, 0, true, [
    forge.asn1.create(
      forge.asn1.Class.UNIVERSAL,
      forge.asn1.Type.OCTETSTRING,
      false,
      cnpj,
    ),
  ]);
  return forge.asn1.create(forge.asn1.Class.CONTEXT_SPECIFIC, 0, true, [
    oid,
    valor,
  ]);
}

function extensoes(opcoes: OpcoesPfx) {
  if (!opcoes.cnpj || opcoes.cnpjNoCn) return [];
  const san = forge.asn1.create(
    forge.asn1.Class.UNIVERSAL,
    forge.asn1.Type.SEQUENCE,
    true,
    [otherNameCnpj(opcoes.cnpj)],
  );
  return [{ id: '2.5.29.17', critical: false, value: san }];
}

function commonName(opcoes: OpcoesPfx): string {
  const titular = opcoes.titular ?? 'Empresa de Teste LTDA';
  if (opcoes.cnpj && opcoes.cnpjNoCn) return `${titular}:${opcoes.cnpj}`;
  return titular;
}

function certificadoDeAc(par: forge.pki.rsa.KeyPair): forge.pki.Certificate {
  const outro = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = outro.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - ANO_MS);
  cert.validity.notAfter = new Date(Date.now() + ANO_MS);
  const nome = [{ name: 'commonName', value: 'AC de Teste' }];
  cert.setSubject(nome);
  cert.setIssuer(nome);
  cert.sign(par.privateKey, forge.md.sha256.create());
  return cert;
}

// PFX com chave e certificado autoassinados. Senha no PKCS#12 com 3DES (formato legado de A1).
export function gerarPfx(opcoes: OpcoesPfx): Buffer {
  const par = parDeChaves();
  const cert = forge.pki.createCertificate();
  cert.publicKey = par.publicKey;
  cert.serialNumber = randomBytes(8).toString('hex');
  const agora = Date.now();
  cert.validity.notBefore = opcoes.validoDe ?? new Date(agora - ANO_MS);
  cert.validity.notAfter = opcoes.validoAte ?? new Date(agora + ANO_MS);
  const nome = [
    { name: 'countryName', value: 'BR' },
    { name: 'commonName', value: commonName(opcoes) },
  ];
  cert.setSubject(nome);
  cert.setIssuer(nome);
  cert.setExtensions(extensoes(opcoes));
  cert.sign(par.privateKey, forge.md.sha256.create());
  const certificados = opcoes.cadeiaAntes
    ? [certificadoDeAc(par), cert]
    : [cert];
  const chave = opcoes.semChave ? null : par.privateKey;
  const p12 = forge.pkcs12.toPkcs12Asn1(chave, certificados, opcoes.senha, {
    algorithm: '3des',
  });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary');
}
