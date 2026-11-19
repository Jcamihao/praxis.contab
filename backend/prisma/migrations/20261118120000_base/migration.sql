-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Escritorio" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Escritorio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Usuario" (
    "id" TEXT NOT NULL,
    "escritorioId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "senhaHash" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Usuario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ModuloContratado" (
    "id" TEXT NOT NULL,
    "escritorioId" TEXT NOT NULL,
    "modulo" TEXT NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ModuloContratado_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Cliente" (
    "id" TEXT NOT NULL,
    "escritorioId" TEXT NOT NULL,
    "cnpj" TEXT NOT NULL,
    "razaoSocial" TEXT NOT NULL,
    "crt" INTEGER NOT NULL,
    "uf" VARCHAR(2) NOT NULL,
    "codigoUf" INTEGER NOT NULL,
    "municipio" INTEGER NOT NULL,

    CONSTRAINT "Cliente_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Conferencia" (
    "id" TEXT NOT NULL,
    "escritorioId" TEXT NOT NULL,
    "criadaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'processando',
    "versoes" JSONB NOT NULL,

    CONSTRAINT "Conferencia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Documento" (
    "id" TEXT NOT NULL,
    "escritorioId" TEXT NOT NULL,
    "conferenciaId" TEXT NOT NULL,
    "clienteId" TEXT,
    "tipo" TEXT NOT NULL,
    "chaveAcesso" TEXT NOT NULL,
    "emitenteCnpj" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "motivo" TEXT,
    "hash" TEXT NOT NULL,
    "xmlOriginal" TEXT NOT NULL,
    "dhFatoGerador" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Documento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConferenciaItem" (
    "id" TEXT NOT NULL,
    "escritorioId" TEXT NOT NULL,
    "conferenciaId" TEXT NOT NULL,
    "documentoId" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "ncm" TEXT,
    "nbs" TEXT,
    "cst" TEXT NOT NULL,
    "cClassTrib" TEXT NOT NULL,
    "baseCalculo" DECIMAL(18,4) NOT NULL,
    "vCbsNota" DECIMAL(18,4),
    "vCbsCalculado" DECIMAL(18,4),
    "vIbsNota" DECIMAL(18,4),
    "vIbsCalculado" DECIMAL(18,4),
    "vIsNota" DECIMAL(18,4),
    "vIsCalculado" DECIMAL(18,4),
    "diferenca" DECIMAL(18,4),
    "estado" TEXT NOT NULL,
    "memoriaCalculo" TEXT,
    "erroCodigo" TEXT,
    "erroDescricao" TEXT,

    CONSTRAINT "ConferenciaItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Usuario_email_key" ON "Usuario"("email");

-- CreateIndex
CREATE UNIQUE INDEX "ModuloContratado_escritorioId_modulo_key" ON "ModuloContratado"("escritorioId", "modulo");

-- CreateIndex
CREATE UNIQUE INDEX "Cliente_escritorioId_cnpj_key" ON "Cliente"("escritorioId", "cnpj");

-- CreateIndex
CREATE UNIQUE INDEX "Conferencia_id_escritorioId_key" ON "Conferencia"("id", "escritorioId");

-- CreateIndex
CREATE UNIQUE INDEX "Documento_escritorioId_chaveAcesso_key" ON "Documento"("escritorioId", "chaveAcesso");

-- CreateIndex
CREATE UNIQUE INDEX "Documento_id_escritorioId_key" ON "Documento"("id", "escritorioId");

-- AddForeignKey
ALTER TABLE "Usuario" ADD CONSTRAINT "Usuario_escritorioId_fkey" FOREIGN KEY ("escritorioId") REFERENCES "Escritorio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModuloContratado" ADD CONSTRAINT "ModuloContratado_escritorioId_fkey" FOREIGN KEY ("escritorioId") REFERENCES "Escritorio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cliente" ADD CONSTRAINT "Cliente_escritorioId_fkey" FOREIGN KEY ("escritorioId") REFERENCES "Escritorio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conferencia" ADD CONSTRAINT "Conferencia_escritorioId_fkey" FOREIGN KEY ("escritorioId") REFERENCES "Escritorio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Documento" ADD CONSTRAINT "Documento_escritorioId_fkey" FOREIGN KEY ("escritorioId") REFERENCES "Escritorio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Documento" ADD CONSTRAINT "Documento_conferenciaId_escritorioId_fkey" FOREIGN KEY ("conferenciaId", "escritorioId") REFERENCES "Conferencia"("id", "escritorioId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConferenciaItem" ADD CONSTRAINT "ConferenciaItem_escritorioId_fkey" FOREIGN KEY ("escritorioId") REFERENCES "Escritorio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConferenciaItem" ADD CONSTRAINT "ConferenciaItem_conferenciaId_escritorioId_fkey" FOREIGN KEY ("conferenciaId", "escritorioId") REFERENCES "Conferencia"("id", "escritorioId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConferenciaItem" ADD CONSTRAINT "ConferenciaItem_documentoId_escritorioId_fkey" FOREIGN KEY ("documentoId", "escritorioId") REFERENCES "Documento"("id", "escritorioId") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =====================================================================================
-- Regras que o Prisma nao expressa: CHECK, privilegios minimos e RLS por escritorio.
-- Padrao do praxis.psi (migration documento): REVOKE ALL + GRANT minimo, ENABLE + FORCE RLS,
-- policy com current_setting(..., true). FORCE vale tambem para o dono: sem ele, o owner
-- (que roda as migrations) veria tudo.
-- =====================================================================================

-- CHECKs: valores fixos no banco (o Prisma trata como text/int).
ALTER TABLE "Usuario" ADD CONSTRAINT "Usuario_email_check" CHECK ("email" = lower("email"));
ALTER TABLE "ModuloContratado" ADD CONSTRAINT "ModuloContratado_modulo_check" CHECK ("modulo" IN ('conferencia', 'nfse'));
ALTER TABLE "Cliente" ADD CONSTRAINT "Cliente_cnpj_check" CHECK ("cnpj" ~ '^[0-9]{14}$');
ALTER TABLE "Cliente" ADD CONSTRAINT "Cliente_crt_check" CHECK ("crt" IN (1, 2, 3));
ALTER TABLE "Cliente" ADD CONSTRAINT "Cliente_uf_check" CHECK (char_length("uf") = 2);
ALTER TABLE "Cliente" ADD CONSTRAINT "Cliente_municipio_check" CHECK ("municipio" BETWEEN 1000000 AND 9999999);
ALTER TABLE "Conferencia" ADD CONSTRAINT "Conferencia_status_check" CHECK ("status" IN ('processando', 'concluida'));
ALTER TABLE "Documento" ADD CONSTRAINT "Documento_tipo_check" CHECK ("tipo" IN ('NFE', 'NFSE'));
ALTER TABLE "Documento" ADD CONSTRAINT "Documento_status_check" CHECK ("status" IN ('pendente', 'processando', 'calculado', 'rejeitado', 'falha_temporaria'));
ALTER TABLE "Documento" ADD CONSTRAINT "Documento_motivo_check" CHECK ("motivo" IS NULL OR "motivo" IN ('XML_INVALIDO', 'TIPO_NAO_SUPORTADO', 'ARQUIVO_GRANDE'));
ALTER TABLE "Documento" ADD CONSTRAINT "Documento_emitenteCnpj_check" CHECK ("emitenteCnpj" ~ '^[0-9]{14}$');
ALTER TABLE "ConferenciaItem" ADD CONSTRAINT "ConferenciaItem_estado_check" CHECK ("estado" IN ('ok', 'divergente', 'simulado', 'erro'));

-- Privilegios: praxis_app parte de zero e recebe so o necessario. Nenhuma tabela tem DELETE.
REVOKE ALL ON "Escritorio", "Usuario", "ModuloContratado", "Cliente", "Conferencia", "Documento", "ConferenciaItem" FROM praxis_app;
GRANT SELECT ON "Escritorio" TO praxis_app;
GRANT SELECT, INSERT ON "Usuario" TO praxis_app;
GRANT SELECT ON "ModuloContratado" TO praxis_app;
GRANT SELECT, INSERT ON "Cliente" TO praxis_app;
GRANT SELECT, INSERT, UPDATE ON "Conferencia" TO praxis_app;
GRANT SELECT, INSERT, UPDATE ON "Documento" TO praxis_app;
GRANT SELECT, INSERT ON "ConferenciaItem" TO praxis_app;

-- RLS ENABLE + FORCE em todas as tabelas com escritorioId (Escritorio: a propria linha).
ALTER TABLE "Escritorio" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Escritorio" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Usuario" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Usuario" FORCE ROW LEVEL SECURITY;
ALTER TABLE "ModuloContratado" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ModuloContratado" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Cliente" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Cliente" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Conferencia" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Conferencia" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Documento" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Documento" FORCE ROW LEVEL SECURITY;
ALTER TABLE "ConferenciaItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ConferenciaItem" FORCE ROW LEVEL SECURITY;

-- Policy padrao: so o escritorio do contexto (USING filtra leitura; WITH CHECK recusa escrita de outro).
CREATE POLICY escritorio_proprio ON "Escritorio"
  USING ("id" = NULLIF(current_setting('app.current_escritorio_id', true), ''))
  WITH CHECK ("id" = NULLIF(current_setting('app.current_escritorio_id', true), ''));

CREATE POLICY escritorio_proprio ON "Usuario"
  USING ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''))
  WITH CHECK ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''));
-- Login acontece antes de se saber o escritorio: so le a linha do e-mail informado (comLogin).
CREATE POLICY usuario_login ON "Usuario"
  FOR SELECT
  USING ("email" = NULLIF(current_setting('app.login_email', true), ''));

CREATE POLICY escritorio_proprio ON "ModuloContratado"
  USING ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''))
  WITH CHECK ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''));

CREATE POLICY escritorio_proprio ON "Cliente"
  USING ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''))
  WITH CHECK ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''));

CREATE POLICY escritorio_proprio ON "Conferencia"
  USING ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''))
  WITH CHECK ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''));

CREATE POLICY escritorio_proprio ON "Documento"
  USING ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''))
  WITH CHECK ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''));

CREATE POLICY escritorio_proprio ON "ConferenciaItem"
  USING ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''))
  WITH CHECK ("escritorioId" = NULLIF(current_setting('app.current_escritorio_id', true), ''));
