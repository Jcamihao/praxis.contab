import type {
  ClienteParaEmissao,
  LeitorCliente,
} from '../../src/emissao/dominio/portas/leitor-cliente';

const DADOS_PADRAO = { municipio: 4113700, crt: 1 };

export class LeitorClienteFalso implements LeitorCliente {
  private readonly clientes = new Map<string, ClienteParaEmissao>();

  cadastrar(
    escritorioId: string,
    clienteId: string,
    cnpj: string,
    dados: Partial<Omit<ClienteParaEmissao, 'cnpj'>> = {},
  ): void {
    this.clientes.set(`${escritorioId}|${clienteId}`, {
      ...DADOS_PADRAO,
      ...dados,
      cnpj,
    });
  }

  obter(
    escritorioId: string,
    clienteId: string,
  ): Promise<ClienteParaEmissao | null> {
    const cliente = this.clientes.get(`${escritorioId}|${clienteId}`);
    return Promise.resolve(cliente ?? null);
  }
}
