import { createHash } from 'crypto';
import * as forge from 'node-forge';
import type {
  DadosCertificado,
  LeitorCertificado,
} from '../../dominio/portas/leitor-certificado';
import { CertificadoInvalido } from '../../dominio/erros';

// OID ICP-Brasil do CNPJ do titular dentro de subjectAltName (otherName).
const OID_CNPJ_TITULAR = '2.16.76.1.3.3';
const TIPO_OTHER_NAME = 0;
const CNPJ_NO_CN = /:(\d{14})$/;

type NomeAlternativo = { type: number; value: unknown };
type ExtensaoForge = { name?: string; altNames?: NomeAlternativo[] };
type Nodo = { value: unknown };
type CampoNome = { value?: unknown };

// node-forge le PFX antigo (RC2-40 e 3DES, comum em A1 de AC brasileira) que o tls nativo recusa.
export class LeitorPfx implements LeitorCertificado {
  ler(pfx: Buffer, senha: string): Promise<DadosCertificado> {
    return new Promise((resolve) => resolve(extrair(pfx, senha)));
  }
}

function extrair(pfx: Buffer, senha: string): DadosCertificado {
  const certificado = primeiroCertificado(pfx, senha);
  const cn = textoDo(certificado.subject.getField('CN') as CampoNome | null);
  const cnpj = cnpjDoOtherName(certificado) ?? cnpjDoCn(cn);
  if (cnpj === undefined || cn === undefined) {
    throw new CertificadoInvalido();
  }
  return {
    cnpjTitular: cnpj,
    titular: cn.replace(CNPJ_NO_CN, '').replace(/:$/, ''),
    validoDe: certificado.validity.notBefore,
    validoAte: certificado.validity.notAfter,
    impressaoDigital: impressaoDigital(certificado),
  };
}

function primeiroCertificado(
  pfx: Buffer,
  senha: string,
): forge.pki.Certificate {
  try {
    const asn1 = forge.asn1.fromDer(pfx.toString('binary'));
    const p12 = forge.pkcs12.pkcs12FromAsn1(asn1, senha);
    const bolsas = p12.getBags({ bagType: forge.pki.oids.certBag });
    const cert = bolsas[forge.pki.oids.certBag]?.[0]?.cert;
    if (cert === undefined) throw new CertificadoInvalido();
    return cert;
  } catch {
    // Mensagem do node-forge nunca sai: pode citar senha ou trecho do arquivo.
    throw new CertificadoInvalido();
  }
}

function cnpjDoOtherName(
  certificado: forge.pki.Certificate,
): string | undefined {
  const extensoes = certificado.extensions as ExtensaoForge[];
  const san = extensoes.find((e) => e.name === 'subjectAltName');
  for (const nome of san?.altNames ?? []) {
    const digitos = cnpjDeOtherName(nome);
    if (digitos !== undefined) return digitos;
  }
  return undefined;
}

// otherName = [0] { OID, [0] EXPLICIT valor }. Valor do CNPJ: 14 digitos.
function cnpjDeOtherName(nome: NomeAlternativo): string | undefined {
  if (nome.type !== TIPO_OTHER_NAME || !Array.isArray(nome.value))
    return undefined;
  const [oid, explicito] = nome.value as Nodo[];
  if (oid === undefined || explicito === undefined) return undefined;
  if (typeof oid.value !== 'string') return undefined;
  if (forge.asn1.derToOid(oid.value) !== OID_CNPJ_TITULAR) return undefined;
  const valor = Array.isArray(explicito.value)
    ? (explicito.value[0] as Nodo | undefined)?.value
    : undefined;
  const digitos = typeof valor === 'string' ? valor.replace(/\D/g, '') : '';
  return /^\d{14}$/.test(digitos) ? digitos : undefined;
}

function textoDo(
  campo: { value?: unknown } | null | undefined,
): string | undefined {
  return typeof campo?.value === 'string' ? campo.value : undefined;
}

function cnpjDoCn(cn: string | undefined): string | undefined {
  return cn === undefined ? undefined : CNPJ_NO_CN.exec(cn)?.[1];
}

function impressaoDigital(certificado: forge.pki.Certificate): string {
  const der = forge.asn1
    .toDer(forge.pki.certificateToAsn1(certificado))
    .getBytes();
  return createHash('sha256').update(Buffer.from(der, 'binary')).digest('hex');
}
