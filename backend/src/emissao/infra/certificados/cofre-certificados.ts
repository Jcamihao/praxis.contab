import { aadCertificado, desempacotarSegredo } from '../../dominio/certificado';
import { CertificadoNaoCadastrado } from '../../dominio/erros';
import type { CifradorSegredo } from '../../dominio/portas/cifrador-segredo';
import type { RepositorioCertificados } from '../../dominio/portas/repositorio-certificados';

export type MaterialCertificado = {
  pfx: Buffer;
  senha: string;
  limpar(): void;
};

// Uso interno de infra (assinatura e canal mTLS). Nunca exposto por rota.
export interface CofreCertificados {
  abrir(escritorioId: string, clienteId: string): Promise<MaterialCertificado>;
}

export class CofreCertificadosCifrado implements CofreCertificados {
  constructor(
    private readonly repositorio: RepositorioCertificados,
    private readonly cifrador: CifradorSegredo,
  ) {}

  async abrir(
    escritorioId: string,
    clienteId: string,
  ): Promise<MaterialCertificado> {
    const certificado = await this.repositorio.obter(escritorioId, clienteId);
    if (certificado === null) throw new CertificadoNaoCadastrado();
    const aad = aadCertificado(escritorioId, clienteId);
    const bruto = await this.cifrador.decifrar(certificado.envelope, aad);
    try {
      const { pfx, senha } = desempacotarSegredo(bruto);
      return { pfx, senha, limpar: () => pfx.fill(0) };
    } finally {
      bruto.fill(0);
    }
  }
}
