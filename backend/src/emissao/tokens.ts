// Tokens de injeção das portas. Só emissao.module.ts liga implementação a token.
export const PROVEDOR_CHAVE_MESTRA = Symbol('ProvedorChaveMestra');
export const CIFRADOR_SEGREDO = Symbol('CifradorSegredo');
export const LEITOR_CERTIFICADO = Symbol('LeitorCertificado');
export const REPOSITORIO_CERTIFICADOS = Symbol('RepositorioCertificados');
export const LEITOR_CLIENTE = Symbol('LeitorCliente');
export const RELOGIO = Symbol('Relogio');
