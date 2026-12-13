-- Modulo emissao (NFS-e nacional): cofre de certificados, sequencia da DPS, pedidos e documentos.
-- clienteId e UUID simples, sem FK para outro modulo. Padrao da migration base: RLS por escritorio.

-- CreateTable
CREATE TABLE "EmissaoCertificado" (
    "id" TEXT NOT NULL,
    "escritorioId" TEXT NOT NULL,
    "clienteId" TEXT NOT NULL,
    "cnpj" TEXT NOT NULL,
    "titular" TEXT NOT NULL,
    "validoDe" TIMESTAMP(3) NOT NULL,
    "validoAte" TIMESTAMP(3) NOT NULL,
    "impressaoDigital" TEXT NOT NULL,
    "idChave" TEXT NOT NULL,
    "dekCifrada" BYTEA NOT NULL,
    "iv" BYTEA NOT NULL,
    "tag" BYTEA NOT NULL,
    "segredoCifrado" BYTEA NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmissaoCertificado_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmissaoSequencia" (
    "escritorioId" TEXT NOT NULL,
    "clienteId" TEXT NOT NULL,
    "serie" TEXT NOT NULL,
    "ultimoNumero" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "EmissaoSequencia_pkey" PRIMARY KEY ("escritorioId", "clienteId", "serie")
);

-- CreateTable
CREATE TABLE "EmissaoPedido" (
    "id" TEXT NOT NULL,
    "escritorioId" TEXT NOT NULL,
    "clienteId" TEXT NOT NULL,
    "chaveIdempotencia" TEXT NOT NULL,
    "hashCorpo" TEXT NOT NULL,
    "estado" TEXT NOT NULL,
    "serie" TEXT NOT NULL,
    "numeroDps" BIGINT NOT NULL,
    "dados" JSONB NOT NULL,
    "tentativas" INTEGER NOT NULL DEFAULT 0,
    "proximaTentativaEm" TIMESTAMP(3),
    "bloqueadoAte" TIMESTAMP(3),
    "chaveAcesso" TEXT,
    "motivos" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmissaoPedido_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmissaoDocumento" (
    "id" TEXT NOT NULL,
    "escritorioId" TEXT NOT NULL,
    "pedidoId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "conteudo" BYTEA NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmissaoDocumento_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmissaoCertificado_escritorioId_clienteId_key" ON "EmissaoCertificado"("escritorioId", "clienteId");

-- CreateIndex
CREATE UNIQUE INDEX "EmissaoPedido_escritorioId_chaveIdempotencia_key" ON "EmissaoPedido"("escritorioId", "chaveIdempotencia");

-- CreateIndex
CREATE UNIQUE INDEX "EmissaoPedido_id_escritorioId_key" ON "EmissaoPedido"("id", "escritorioId");

-- AddForeignKey
ALTER TABLE "EmissaoCertificado" ADD CONSTRAINT "EmissaoCertificado_escritorioId_fkey" FOREIGN KEY ("escritorioId") REFERENCES "Escritorio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmissaoSequencia" ADD CONSTRAINT "EmissaoSequencia_escritorioId_fkey" FOREIGN KEY ("escritorioId") REFERENCES "Escritorio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmissaoPedido" ADD CONSTRAINT "EmissaoPedido_escritorioId_fkey" FOREIGN KEY ("escritorioId") REFERENCES "Escritorio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmissaoDocumento" ADD CONSTRAINT "EmissaoDocumento_escritorioId_fkey" FOREIGN KEY ("escritorioId") REFERENCES "Escritorio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmissaoDocumento" ADD CONSTRAINT "EmissaoDocumento_pedidoId_escritorioId_fkey" FOREIGN KEY ("pedidoId", "escritorioId") REFERENCES "EmissaoPedido"("id", "escritorioId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =====================================================================================
-- CHECKs, privilegios minimos e RLS (mesmo padrao da migration base).
-- =====================================================================================

ALTER TABLE "EmissaoCertificado" ADD CONSTRAINT "EmissaoCertificado_cnpj_check" CHECK ("cnpj" ~ '^[0-9]{14}$');
ALTER TABLE "EmissaoSequencia" ADD CONSTRAINT "EmissaoSequencia_ultimoNumero_check" CHECK ("ultimoNumero" >= 0);
ALTER TABLE "EmissaoPedido" ADD CONSTRAINT "EmissaoPedido_estado_check" CHECK ("estado" IN ('PENDENTE', 'ENVIANDO', 'AUTORIZADA', 'REJEITADA', 'INCERTA', 'CANCELANDO', 'CANCELADA'));
ALTER TABLE "EmissaoPedido" ADD CONSTRAINT "EmissaoPedido_tentativas_check" CHECK ("tentativas" >= 0);
ALTER TABLE "EmissaoDocumento" ADD CONSTRAINT "EmissaoDocumento_tipo_check" CHECK ("tipo" IN ('XML', 'PDF'));

-- Privilegios: praxis_app parte de zero. Nenhuma tabela de emissao tem DELETE.
REVOKE ALL ON "EmissaoCertificado", "EmissaoSequencia", "EmissaoPedido", "EmissaoDocumento" FROM praxis_app;
GRANT SELECT, INSERT, UPDATE ON "EmissaoCertificado" TO praxis_app;
GRANT SELECT, INSERT, UPDATE ON "EmissaoSequencia" TO praxis_app;
GRANT SELECT, INSERT, UPDATE ON "EmissaoPedido" TO praxis_app;
GRANT SELECT, INSERT ON "EmissaoDocumento" TO praxis_app;

ALTER TABLE "EmissaoCertificado" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EmissaoCertificado" FORCE ROW LEVEL SECURITY;
ALTER TABLE "EmissaoSequencia" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EmissaoSequencia" FORCE ROW LEVEL SECURITY;
ALTER TABLE "EmissaoPedido" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EmissaoPedido" FORCE ROW LEVEL SECURITY;
ALTER TABLE "EmissaoDocumento" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EmissaoDocumento" FORCE ROW LEVEL SECURITY;

CREATE POLICY escritorio_proprio ON "EmissaoCertificado"
  USING ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''))
  WITH CHECK ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''));

CREATE POLICY escritorio_proprio ON "EmissaoSequencia"
  USING ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''))
  WITH CHECK ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''));

CREATE POLICY escritorio_proprio ON "EmissaoPedido"
  USING ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''))
  WITH CHECK ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''));

CREATE POLICY escritorio_proprio ON "EmissaoDocumento"
  USING ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''))
  WITH CHECK ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''));
