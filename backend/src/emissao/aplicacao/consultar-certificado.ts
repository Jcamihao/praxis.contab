import { CertificadoNaoCadastrado } from '../dominio/erros';
import type { RepositorioCertificados } from '../dominio/portas/repositorio-certificados';

export type ResumoCertificado = {
  titular: string;
  validoAte: Date;
  impressaoDigital: string;
};

// Devolve so o resumo publico. O envelope cifrado nunca sai daqui.
export class ConsultarCertificado {
  constructor(private readonly repositorio: RepositorioCertificados) {}

  async executar(
    escritorioId: string,
    clienteId: string,
  ): Promise<ResumoCertificado> {
    const certificado = await this.repositorio.obter(escritorioId, clienteId);
    if (certificado === null) throw new CertificadoNaoCadastrado();
    const { titular, validoAte, impressaoDigital } = certificado.metadados;
    return { titular, validoAte, impressaoDigital };
  }
}
