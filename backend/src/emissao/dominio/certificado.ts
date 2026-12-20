import type { DadosCertificado } from './portas/leitor-certificado';
import type { EnvelopeCifrado } from './envelope';
import {
  CertificadoInvalido,
  CertificadoVencido,
  CnpjDoCertificadoDiferente,
} from './erros';

export type MetadadosCertificado = Omit<DadosCertificado, 'cnpjTitular'> & {
  cnpj: string;
};

export type CertificadoCifrado = {
  metadados: MetadadosCertificado;
  envelope: EnvelopeCifrado;
};

export type SegredoPfx = { pfx: Buffer; senha: string };

export function aadCertificado(
  escritorioId: string,
  clienteId: string,
): string {
  return `${escritorioId}:${clienteId}`;
}

export function validarCertificado(
  dados: DadosCertificado,
  cnpjCliente: string,
  agora: Date,
): void {
  exigirVigente(dados.validoAte, agora);
  if (dados.cnpjTitular !== cnpjCliente) {
    throw new CnpjDoCertificadoDiferente();
  }
}

export function exigirVigente(validoAte: Date, agora: Date): void {
  if (validoAte.getTime() <= agora.getTime()) {
    throw new CertificadoVencido();
  }
}

// Segredo = PFX + senha num unico buffer JSON (PFX em base64). Nunca gravado em claro.
export function empacotarSegredo(pfx: Buffer, senha: string): Buffer {
  return Buffer.from(
    JSON.stringify({ pfx: pfx.toString('base64'), senha }),
    'utf8',
  );
}

export function desempacotarSegredo(bruto: Buffer): SegredoPfx {
  const texto = bruto.toString('utf8');
  const partes = lerPartes(texto);
  return { pfx: Buffer.from(partes.pfx, 'base64'), senha: partes.senha };
}

function lerPartes(texto: string): { pfx: string; senha: string } {
  try {
    const obj: unknown = JSON.parse(texto);
    if (
      typeof obj === 'object' &&
      obj !== null &&
      'pfx' in obj &&
      'senha' in obj &&
      typeof obj.pfx === 'string' &&
      typeof obj.senha === 'string'
    ) {
      return { pfx: obj.pfx, senha: obj.senha };
    }
  } catch {
    // cai no erro de dominio abaixo, sem ecoar o conteudo
  }
  throw new CertificadoInvalido();
}
