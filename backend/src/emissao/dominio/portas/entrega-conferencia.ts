// Porta de entrega da NFS-e autorizada a Conferencia (sem chave estrangeira entre modulos).
// A autorizacao ja esta comitada quando a entrega e chamada: falha de entrega nunca desfaz
// o pedido nem o estado. Quem implementa decide as novas tentativas.
export type EntregaNotaAutorizada = {
  escritorioId: string;
  clienteId: string;
  xmlAutorizado: string;
};

export interface EntregaConferencia {
  entregar(nota: EntregaNotaAutorizada): Promise<void>;
}
