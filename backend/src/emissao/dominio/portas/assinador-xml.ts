// Assina a DPS sem Signature e devolve o XML com Signature. Falha lanca AssinaturaFalhou sem dados sensiveis.
export interface AssinadorXml {
  assinar(
    xml: string,
    escritorioId: string,
    clienteId: string,
  ): Promise<string>;
}
