// Documentos de um pedido de emissao (XML autorizado e PDF/DANFSe).
export type TipoDocumento = 'XML' | 'PDF';

export interface RepositorioDocumentos {
  // Append-only: gravar de novo guarda a nova versao; obter devolve a mais recente.
  salvar(
    escritorioId: string,
    pedidoId: string,
    tipo: TipoDocumento,
    conteudo: Buffer,
  ): Promise<void>;
  obter(
    escritorioId: string,
    pedidoId: string,
    tipo: TipoDocumento,
  ): Promise<Buffer | null>;
}
