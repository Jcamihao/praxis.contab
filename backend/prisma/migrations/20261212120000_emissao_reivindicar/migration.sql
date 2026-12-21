-- Modo worker (reivindicacao de pedidos entre escritorios).
-- Por que: o worker precisa listar escritorios com trabalho antes de abrir o contexto de cada um;
-- a tabela Escritorio tem RLS FORCE e praxis_app nao le escritorios de outros. Esta policy so
-- libera SELECT em EmissaoPedido quando app.modo_worker = 'on' (setado so por comModoWorker, LOCAL).
-- Nenhuma policy nova de INSERT/UPDATE/DELETE: escrita continua so pelo escritorio_proprio.

-- Reivindicacao: contadores e lease. tentativasLocais separa falha local de envio (tentativas).
ALTER TABLE "EmissaoPedido" ADD COLUMN "tentativasLocais" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "EmissaoPedido" ADD COLUMN "reivindicadoAte" TIMESTAMP(3);
ALTER TABLE "EmissaoPedido" ADD CONSTRAINT "EmissaoPedido_tentativasLocais_check" CHECK ("tentativasLocais" >= 0);

-- Busca por elegibilidade do worker.
CREATE INDEX "EmissaoPedido_estado_proximaTentativaEm_bloqueadoAte_idx" ON "EmissaoPedido"("estado", "proximaTentativaEm", "bloqueadoAte");

CREATE POLICY modo_worker_leitura ON "EmissaoPedido"
  FOR SELECT TO praxis_app
  USING (current_setting('app.modo_worker', true) = 'on');
