-- Modulo emissao (rotas de certificado exigem @ModuloRequerido('emissao')).
ALTER TABLE "ModuloContratado" DROP CONSTRAINT "ModuloContratado_modulo_check";
ALTER TABLE "ModuloContratado" ADD CONSTRAINT "ModuloContratado_modulo_check" CHECK ("modulo" IN ('conferencia', 'nfse', 'emissao'));
