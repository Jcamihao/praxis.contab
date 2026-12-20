// Valida o XML contra o XSD oficial. Falha lanca DpsInvalida com os motivos do schema.
export interface ValidadorXsd {
  validar(xml: string): Promise<void>;
}
