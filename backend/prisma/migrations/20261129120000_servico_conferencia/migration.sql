-- Servico da conferencia (Tarefa 6). Mudancas sobre a migration base; RLS e grants continuam valendo.

-- Cliente: entradas do Simples Nacional (decisao do dono, 2026-11-29: ficam no cadastro do cliente).
-- Todas nullable: so sao exigidas para CRT 1, no momento do calculo.
ALTER TABLE "Cliente" ADD COLUMN "pIBSSN" DECIMAL(9,4);
ALTER TABLE "Cliente" ADD COLUMN "pCBSSN" DECIMAL(9,4);
ALTER TABLE "Cliente" ADD COLUMN "cAtivSN" TEXT;
ALTER TABLE "Cliente" ADD CONSTRAINT "Cliente_cAtivSN_check" CHECK ("cAtivSN" IS NULL OR char_length("cAtivSN") BETWEEN 1 AND 10);

-- Documento: arquivo rejeitado pode nao ter tipo nem emitente. nomeArquivo e obrigatorio.
ALTER TABLE "Documento" ALTER COLUMN "tipo" DROP NOT NULL;
ALTER TABLE "Documento" ALTER COLUMN "emitenteCnpj" DROP NOT NULL;
ALTER TABLE "Documento" ADD COLUMN "nomeArquivo" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Documento" ALTER COLUMN "nomeArquivo" DROP DEFAULT;
ALTER TABLE "Documento" ADD COLUMN "pendencia" TEXT;
ALTER TABLE "Documento" ADD CONSTRAINT "Documento_pendencia_check" CHECK ("pendencia" IS NULL OR "pendencia" IN ('CLIENTE_NAO_CADASTRADO', 'CRT_NAO_SUPORTADO', 'NOTA_DE_ENTRADA'));
