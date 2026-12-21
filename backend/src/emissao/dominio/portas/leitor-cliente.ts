export type ClienteParaEmissao = {
  cnpj: string;
  municipio: number;
  crt: number;
};

// Le so o necessario do cliente. Cliente de outro escritorio devolve null.
export interface LeitorCliente {
  obter(
    escritorioId: string,
    clienteId: string,
  ): Promise<ClienteParaEmissao | null>;
}
