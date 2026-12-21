import type {
  ClienteParaCertificado,
  LeitorCliente,
} from '../../src/emissao/dominio/portas/leitor-cliente';

export class LeitorClienteFalso implements LeitorCliente {
  private readonly clientes = new Map<string, ClienteParaCertificado>();

  cadastrar(escritorioId: string, clienteId: string, cnpj: string): void {
    this.clientes.set(`${escritorioId}|${clienteId}`, { cnpj });
  }

  obter(
    escritorioId: string,
    clienteId: string,
  ): Promise<ClienteParaCertificado | null> {
    const cliente = this.clientes.get(`${escritorioId}|${clienteId}`);
    return Promise.resolve(cliente ?? null);
  }
}
