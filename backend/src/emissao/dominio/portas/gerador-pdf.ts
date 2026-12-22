// Gerador de PDF (DANFSe) do XML autorizado. Implementacao em infra/documentos.
// `cancelada` define a situacao da nota no canhoto (stc): false = valida, true = cancelada.
export interface GeradorPdf {
  gerar(xmlAutorizado: string, cancelada: boolean): Promise<Buffer>;
}
