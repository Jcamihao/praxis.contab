// Tokens de injeção das portas. Só emissao.module.ts liga implementação a token.
export const PROVEDOR_CHAVE_MESTRA = Symbol('ProvedorChaveMestra');
export const CIFRADOR_SEGREDO = Symbol('CifradorSegredo');
export const LEITOR_CERTIFICADO = Symbol('LeitorCertificado');
export const REPOSITORIO_CERTIFICADOS = Symbol('RepositorioCertificados');
export const LEITOR_CLIENTE = Symbol('LeitorCliente');
export const RELOGIO = Symbol('Relogio');
export const MONTADOR_DPS = Symbol('MontadorDps');
export const MONTADOR_EVENTO = Symbol('MontadorEventoCancelamento');
export const VALIDADOR_XSD = Symbol('ValidadorXsd');
export const VALIDADOR_XSD_EVENTO = Symbol('ValidadorXsdEvento');
export const ASSINADOR_XML = Symbol('AssinadorXml');
export const CLIENTE_SEFIN = Symbol('ClienteSefin');
export const REPOSITORIO_PEDIDOS = Symbol('RepositorioPedidos');
export const CALCULADOR_HASH = Symbol('CalculadorHash');
export const REPOSITORIO_DOCUMENTOS = Symbol('RepositorioDocumentos');
export const GERADOR_PDF = Symbol('GeradorPdf');
export const ENTREGA_CONFERENCIA = Symbol('EntregaConferencia');
