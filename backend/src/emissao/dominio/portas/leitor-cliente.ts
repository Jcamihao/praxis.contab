export type ClienteParaCertificado = { cnpj: string };

// Le so o necessario do cliente. Cliente de outro escritorio devolve null.
export interface LeitorCliente {
  obter(
    escritorioId: string,
    clienteId: string,
  ): Promise<ClienteParaCertificado | null>;
}
