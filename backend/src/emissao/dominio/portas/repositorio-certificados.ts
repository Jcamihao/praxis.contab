import type { CertificadoCifrado } from '../certificado';

// Um certificado por escritorio e cliente: salvar substitui o anterior.
export interface RepositorioCertificados {
  salvar(
    escritorioId: string,
    clienteId: string,
    certificado: CertificadoCifrado,
  ): Promise<void>;
  obter(
    escritorioId: string,
    clienteId: string,
  ): Promise<CertificadoCifrado | null>;
}
