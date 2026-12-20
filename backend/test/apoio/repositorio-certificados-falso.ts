import type { CertificadoCifrado } from '../../src/emissao/dominio/certificado';
import type { RepositorioCertificados } from '../../src/emissao/dominio/portas/repositorio-certificados';

export function certificadoCifradoTeste(
  cnpj: string,
  validoAte: Date,
): CertificadoCifrado {
  return {
    metadados: {
      cnpj,
      titular: 'Titular de teste',
      validoDe: new Date('2026-01-01T00:00:00Z'),
      validoAte,
      impressaoDigital: 'digital-teste',
    },
    envelope: {
      idChave: 'chave-teste',
      dekCifrada: Buffer.alloc(0),
      iv: Buffer.alloc(0),
      tag: Buffer.alloc(0),
      dados: Buffer.alloc(0),
    },
  };
}

export class RepositorioCertificadosFalso implements RepositorioCertificados {
  private readonly certificados = new Map<string, CertificadoCifrado>();

  salvar(
    escritorioId: string,
    clienteId: string,
    certificado: CertificadoCifrado,
  ): Promise<void> {
    this.certificados.set(`${escritorioId}|${clienteId}`, certificado);
    return Promise.resolve();
  }

  obter(
    escritorioId: string,
    clienteId: string,
  ): Promise<CertificadoCifrado | null> {
    const certificado = this.certificados.get(`${escritorioId}|${clienteId}`);
    return Promise.resolve(certificado ?? null);
  }
}
