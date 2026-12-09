-- Avisos de classificação (cClassTrib, NBS, NCM) no item da conferência. Só informam: não mudam o estado.
ALTER TABLE "ConferenciaItem" ADD COLUMN "avisos" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ConferenciaItem" ADD CONSTRAINT "ConferenciaItem_avisos_check" CHECK ("avisos" <@ ARRAY['CLASSIFICACAO_INEXISTENTE', 'NBS_INCOMPATIVEL', 'NCM_INCOMPATIVEL']::TEXT[]);
