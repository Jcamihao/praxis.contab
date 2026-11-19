// Leitura da árvore do fast-xml-parser com regras estritas. Qualquer ambiguidade vira XML_INVALIDO:
// elemento repetido onde se espera um, texto onde se espera elemento (ou o contrário), chave ausente.
import { XmlRejeitadoError } from './tipos';

export type No = Record<string, unknown>;

// Padrões tirados dos XSD (tiposBasico_v4.00, DFeTiposBasicos_v1.00, tiposSimples_v1.01).
export const CNPJ = /^\d{14}$/;
export const UF = /^[A-Z]{2}$/;
export const MUNICIPIO = /^\d{7}$/;
export const CODIGO_UF = /^\d{2}$/;
// NCM no XSD da NF-e: 2 dígitos (capítulo) ou 8.
export const NCM = /^(\d{2}|\d{8})$/;
// uCom (TString do XSD, 1 a 6 caracteres): sem espaço nas pontas e sem caractere de controle ASCII.
export const UNIDADE = /^[!-ÿ](?:[ -ÿ]{0,4}[!-ÿ])?$/;
export const NBS = /^\d{9}$/;
export const CST = /^\d{3}$/;
export const CCLASS_TRIB = /^\d{6}$/;
export const DECIMAL_13_2 = /^(0|0\.\d{2}|[1-9]\d{0,12}(\.\d{2})?)$/;
export const DECIMAL_15_2 = /^(0|0\.\d{2}|[1-9]\d{0,14}(\.\d{2})?)$/;
export const QUANTIDADE = /^(0|0\.\d{1,4}|[1-9]\d{0,10}(\.\d{1,4})?)$/;
export const DATA_HORA_UTC =
  /^(((20(([02468][048])|([13579][26]))-02-29))|(20[0-9][0-9])-((((0[1-9])|(1[0-2]))-((0[1-9])|(1\d)|(2[0-8])))|((((0[13578])|(1[02]))-31)|(((0[1,3-9])|(1[0-2]))-(29|30)))))T(20|21|22|23|[0-1]\d):[0-5]\d:[0-5]\d([-,+](0[0-9]|10|11):00|([+](12):00))$/;

export function invalido(): never {
  throw new XmlRejeitadoError('XML_INVALIDO');
}

export function tipoNaoSuportado(): never {
  throw new XmlRejeitadoError('TIPO_NAO_SUPORTADO');
}

export function ehObjeto(valor: unknown): valor is No {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

// Filho único. Ausente => undefined. Repetido, ou pai que não é elemento => inválido.
export function filho(pai: unknown, nome: string): unknown {
  if (pai === undefined) return undefined;
  if (!ehObjeto(pai)) invalido();
  if (!Object.prototype.hasOwnProperty.call(pai, nome)) return undefined;
  const valor = pai[nome];
  if (Array.isArray(valor)) invalido();
  return valor;
}

// Filho que tem de ser elemento (com filhos), não texto.
export function objeto(pai: unknown, nome: string): No | undefined {
  const valor = filho(pai, nome);
  if (valor === undefined) return undefined;
  if (!ehObjeto(valor)) invalido();
  return valor;
}

export function objetoObrigatorio(pai: unknown, nome: string): No {
  const valor = objeto(pai, nome);
  if (valor === undefined) invalido();
  return valor;
}

// Texto de elemento folha ou atributo ('@_x'). Vazio conta como ausente.
export function texto(pai: unknown, nome: string): string | undefined {
  const valor = filho(pai, nome);
  if (valor === undefined || valor === '') return undefined;
  if (typeof valor !== 'string') invalido();
  return valor;
}

export function textoObrigatorio(pai: unknown, nome: string): string {
  const valor = texto(pai, nome);
  if (valor === undefined) invalido();
  return valor;
}

// Texto que, se presente, tem de casar com o padrão do XSD.
export function textoCom(
  pai: unknown,
  nome: string,
  padrao: RegExp,
): string | undefined {
  const valor = texto(pai, nome);
  if (valor === undefined) return undefined;
  if (!padrao.test(valor)) invalido();
  return valor;
}

export function textoObrigatorioCom(
  pai: unknown,
  nome: string,
  padrao: RegExp,
): string {
  const valor = textoCom(pai, nome, padrao);
  if (valor === undefined) invalido();
  return valor;
}

// Lista de filhos repetíveis (ex.: det). Ausente => [].
export function filhos(pai: unknown, nome: string): unknown[] {
  if (pai === undefined) return [];
  if (!ehObjeto(pai)) invalido();
  if (!Object.prototype.hasOwnProperty.call(pai, nome)) return [];
  const valor = pai[nome];
  return Array.isArray(valor) ? valor : [valor];
}

// CNPJ do emitente. CPF no lugar (sem CNPJ) está fora do escopo: TIPO_NAO_SUPORTADO.
export function cnpjDoEmitente(emit: No): string {
  const cnpj = textoCom(emit, 'CNPJ', CNPJ);
  if (cnpj !== undefined) return cnpj;
  if (texto(emit, 'CPF') !== undefined) tipoNaoSuportado();
  return invalido();
}
