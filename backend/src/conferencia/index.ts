// Única porta de entrada do módulo conferencia. Ninguém de fora importa arquivo interno.
export { extrairDocumento } from './importador/importador-xml';
export type {
  DocumentoExtraido,
  GrupoNota,
  ItemExtraido,
  MotivoRejeicao,
} from './importador/tipos';
export { XmlRejeitadoError } from './importador/tipos';
export { ConferenciaModule } from './conferencia.module';
export { ConferenciaService } from './conferencia.service';
export { ClientesService } from './clientes.service';
export type { ClienteResumo } from './clientes.service';
export { comparar } from './comparador';
export type { Comparacao, EstadoComparacao } from './comparador';
