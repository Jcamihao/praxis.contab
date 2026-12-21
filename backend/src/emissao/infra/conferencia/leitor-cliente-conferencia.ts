import { ClientesService } from '../../../conferencia';
import type {
  ClienteParaEmissao,
  LeitorCliente,
} from '../../dominio/portas/leitor-cliente';

// Unica ponte com o modulo conferencia: le so pela interface publica dele, nunca pela tabela.
export class LeitorClienteConferencia implements LeitorCliente {
  constructor(private readonly clientes: ClientesService) {}

  async obter(
    escritorioId: string,
    clienteId: string,
  ): Promise<ClienteParaEmissao | null> {
    const cliente = await this.clientes.obter(escritorioId, clienteId);
    if (cliente === null) return null;
    return {
      cnpj: cliente.cnpj,
      municipio: cliente.municipio,
      crt: cliente.crt,
    };
  }
}
