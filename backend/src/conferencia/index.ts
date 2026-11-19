// Única porta de entrada do módulo conferencia. Ninguém de fora importa arquivo interno.
export { extrairDocumento } from './importador/importador-xml';
export type {
  DocumentoExtraido,
  GrupoNota,
  ItemExtraido,
  MotivoRejeicao,
} from './importador/tipos';
export { XmlRejeitadoError } from './importador/tipos';
