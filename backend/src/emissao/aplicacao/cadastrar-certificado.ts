import {
  aadCertificado,
  empacotarSegredo,
  validarCertificado,
  type MetadadosCertificado,
} from '../dominio/certificado';
import type { CifradorSegredo } from '../dominio/portas/cifrador-segredo';
import type { LeitorCertificado } from '../dominio/portas/leitor-certificado';
import type { RepositorioCertificados } from '../dominio/portas/repositorio-certificados';
import type { Relogio } from '../dominio/portas/relogio';

export type EntradaCadastroCertificado = {
  escritorioId: string;
  clienteId: string;
  cnpjCliente: string;
  pfx: Buffer;
  senha: string;
};

export type ResultadoCadastroCertificado = {
  titular: string;
  validoAte: Date;
  impressaoDigital: string;
};

export class CadastrarCertificado {
  constructor(
    private readonly leitor: LeitorCertificado,
    private readonly repositorio: RepositorioCertificados,
    private readonly cifrador: CifradorSegredo,
    private readonly relogio: Relogio,
  ) {}

  async executar(
    entrada: EntradaCadastroCertificado,
  ): Promise<ResultadoCadastroCertificado> {
    const dados = await this.leitor.ler(entrada.pfx, entrada.senha);
    validarCertificado(dados, entrada.cnpjCliente, this.relogio.agora());

    const aad = aadCertificado(entrada.escritorioId, entrada.clienteId);
    const segredo = empacotarSegredo(entrada.pfx, entrada.senha);
    try {
      const envelope = await this.cifrador.cifrar(segredo, aad);
      const metadados: MetadadosCertificado = {
        cnpj: dados.cnpjTitular,
        titular: dados.titular,
        validoDe: dados.validoDe,
        validoAte: dados.validoAte,
        impressaoDigital: dados.impressaoDigital,
      };
      await this.repositorio.salvar(entrada.escritorioId, entrada.clienteId, {
        metadados,
        envelope,
      });
    } finally {
      segredo.fill(0);
    }

    return {
      titular: dados.titular,
      validoAte: dados.validoAte,
      impressaoDigital: dados.impressaoDigital,
    };
  }
}
