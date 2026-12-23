-- Tarefa 8 (cancelamento): o pedido de cancelamento aceito pela API. Nulo enquanto o
-- escritorio nao pede cancelamento. Forma validada no codigo (mapeamento-pedido), nao no banco.
ALTER TABLE "EmissaoPedido" ADD COLUMN "cancelamento" JSONB;

-- O evento de cancelamento aceito pela Sefin e documento fiscal: nasce junto da transicao CANCELADA.
ALTER TABLE "EmissaoDocumento" DROP CONSTRAINT "EmissaoDocumento_tipo_check";
ALTER TABLE "EmissaoDocumento" ADD CONSTRAINT "EmissaoDocumento_tipo_check"
  CHECK ("tipo" IN ('XML', 'PDF', 'EVENTO_CANCELAMENTO'));
