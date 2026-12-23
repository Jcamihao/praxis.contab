import { gunzipSync, gzipSync } from 'zlib';

// UNICO lugar com suposicoes de fio da Sefin. NAO VERIFICADO, ver docs/pesquisa-sefin-nfse.md (secoes 1 e 3).
// Trocar aqui, nunca no cliente nem no canal.
export const CAMINHO_ENVIO = '/nfse';
export const CAMPO_DPS_XML = 'dpsXmlGZipB64';
export const CAMPO_EVENTO_XML = 'pedidoRegistroEventoXmlGZipB64';
export const CAMPO_NFSE_XML = 'nfseXmlGZipB64';
export const CAMPO_EVENTO_RESPOSTA = 'eventoXmlGZipB64';
export const CAMPO_CHAVE = 'chaveAcesso';
export const CAMPO_ERROS = 'erros';

export const LIMITE_XML_BYTES = 5 * 1024 * 1024;
export const MAX_MOTIVOS = 20;
export const MAX_MOTIVO = 500;

// Chave de acesso NAO VERIFICADO quanto ao formato; a regra usada e 50 posicoes alfanumericas maiusculas.
const PADRAO_CHAVE = /^[0-9A-Z]{50}$/;
const PADRAO_ID_DPS = /^[0-9A-Z]{45}$/;
const PADRAO_BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const STATUS_SUCESSO = new Set([200, 201]);
const STATUS_RECUSA = new Set([400, 409, 422]);

export type RespostaEnvio =
  | { tipo: 'sucesso'; chaveAcesso: string; xml: string }
  | { tipo: 'rejeicao'; motivos: string[] }
  | { tipo: 'incerto' };

export type RespostaEvento =
  | { tipo: 'sucesso'; xml: string }
  | { tipo: 'rejeicao'; motivos: string[] }
  | { tipo: 'incerto' };

export class RespostaIlegivel extends Error {
  constructor() {
    super('Resposta da Sefin ilegivel');
    this.name = 'RespostaIlegivel';
  }
}

export class ChaveAcessoInvalida extends Error {
  constructor() {
    super('Chave de acesso invalida');
    this.name = 'ChaveAcessoInvalida';
  }
}

export class IdDpsInvalido extends Error {
  constructor() {
    super('Id da DPS invalido');
    this.name = 'IdDpsInvalido';
  }
}

export function caminhoDps(idDps: string): string {
  if (!PADRAO_ID_DPS.test(idDps)) throw new IdDpsInvalido();
  return `/dps/${idDps}`;
}

export function caminhoNfse(chave: string): string {
  return `/nfse/${validarChaveAcesso(chave)}`;
}

export function caminhoEventos(chave: string): string {
  return `${caminhoNfse(chave)}/eventos`;
}

export function validarChaveAcesso(chave: string): string {
  if (!PADRAO_CHAVE.test(chave)) throw new ChaveAcessoInvalida();
  return chave;
}

export function codificarXml(xml: string): string {
  return gzipSync(Buffer.from(xml, 'utf8')).toString('base64');
}

export function decodificarXml(b64: string): string {
  if (!PADRAO_BASE64.test(b64)) throw new RespostaIlegivel();
  try {
    const bruto = gunzipSync(Buffer.from(b64, 'base64'), {
      maxOutputLength: LIMITE_XML_BYTES,
    });
    return bruto.toString('utf8');
  } catch {
    throw new RespostaIlegivel();
  }
}

export function montarCorpoEnvio(xml: string): Record<string, string> {
  return { [CAMPO_DPS_XML]: codificarXml(xml) };
}

export function montarCorpoEvento(xml: string): Record<string, string> {
  return { [CAMPO_EVENTO_XML]: codificarXml(xml) };
}

export function interpretarRespostaEnvio(
  status: number,
  corpo: string,
): RespostaEnvio {
  if (STATUS_SUCESSO.has(status)) return lerSucessoEnvio(corpo);
  if (STATUS_RECUSA.has(status)) return lerRecusa(corpo, 'rejeicao');
  return { tipo: 'incerto' };
}

export function interpretarRespostaEvento(
  status: number,
  corpo: string,
): RespostaEvento {
  if (STATUS_SUCESSO.has(status)) return lerSucessoEvento(corpo);
  if (STATUS_RECUSA.has(status)) return lerRecusa(corpo, 'rejeicao');
  return { tipo: 'incerto' };
}

export function lerChaveDps(corpo: string): string {
  const chave = lerObjeto(corpo)[CAMPO_CHAVE];
  if (typeof chave !== 'string' || !PADRAO_CHAVE.test(chave)) {
    throw new RespostaIlegivel();
  }
  return chave;
}

export function lerXmlNfse(corpo: string): string {
  const b64 = lerObjeto(corpo)[CAMPO_NFSE_XML];
  if (typeof b64 !== 'string') throw new RespostaIlegivel();
  return decodificarXml(b64);
}

// NAO VERIFICADO o formato do corpo de GET /nfse/{chave}/eventos: varre o JSON inteiro e
// decodifica todo campo "*XmlGZipB64", aninhado ou nao. Sem XML legivel devolve string vazia.
export function lerXmlsDeEvento(corpo: string): string {
  const xmls: string[] = [];
  coletarXmls(lerObjeto(corpo), xmls);
  return xmls.join('\n');
}

function coletarXmls(valor: unknown, saida: string[]): void {
  if (Array.isArray(valor)) {
    for (const item of valor) coletarXmls(item, saida);
    return;
  }
  if (typeof valor !== 'object' || valor === null) return;
  for (const [nome, item] of Object.entries(valor)) {
    if (typeof item === 'string' && nome.endsWith('XmlGZipB64')) {
      saida.push(decodificarXml(item));
      continue;
    }
    coletarXmls(item, saida);
  }
}

// O evento registrado traz a chave da NFS-e e a descricao ou o codigo do evento.
// O codigo so vale como elemento do leiaute (grupo <e101101> do XSD de eventos
// 1.02): digito solto em timestamp ou protocolo de OUTRO evento nao pode
// confirmar cancelamento.
export function eventoCancelamentoConfirmado(
  xmls: string,
  chave: string,
): boolean {
  if (xmls === '') return false;
  return (
    xmls.includes(chave) && /<e101101[\s/>]|Cancelamento de NFS-e/.test(xmls)
  );
}

function lerSucessoEnvio(corpo: string): RespostaEnvio {
  try {
    const obj = lerObjeto(corpo);
    const chave = validarChaveAcesso(String(obj[CAMPO_CHAVE]));
    return { tipo: 'sucesso', chaveAcesso: chave, xml: lerXmlNfse(corpo) };
  } catch {
    return { tipo: 'incerto' };
  }
}

function lerSucessoEvento(corpo: string): RespostaEvento {
  try {
    const b64 = lerObjeto(corpo)[CAMPO_EVENTO_RESPOSTA];
    if (typeof b64 !== 'string') return { tipo: 'incerto' };
    return { tipo: 'sucesso', xml: decodificarXml(b64) };
  } catch {
    return { tipo: 'incerto' };
  }
}

function lerRecusa(
  corpo: string,
  tipo: 'rejeicao',
): { tipo: 'rejeicao'; motivos: string[] } | { tipo: 'incerto' } {
  const motivos = motivosDoCorpo(corpo);
  return motivos.length > 0 ? { tipo, motivos } : { tipo: 'incerto' };
}

// So codigo e descricao entram no motivo: o resto do corpo pode trazer dado interno.
function motivosDoCorpo(corpo: string): string[] {
  try {
    const erros = lerObjeto(corpo)[CAMPO_ERROS];
    if (!Array.isArray(erros)) return [];
    return erros.flatMap((e: unknown) => motivoDe(e)).slice(0, MAX_MOTIVOS);
  } catch {
    return [];
  }
}

function motivoDe(erro: unknown): string[] {
  if (typeof erro !== 'object' || erro === null) return [];
  const { codigo, descricao } = erro as Record<string, unknown>;
  if (typeof codigo !== 'string' || typeof descricao !== 'string') return [];
  return [`${codigo} - ${descricao}`.slice(0, MAX_MOTIVO)];
}

function lerObjeto(corpo: string): Record<string, unknown> {
  let obj: unknown;
  try {
    obj = JSON.parse(corpo);
  } catch {
    // SyntaxError do JSON cita trecho do corpo: nunca sai daqui.
    throw new RespostaIlegivel();
  }
  if (typeof obj !== 'object' || obj === null) throw new RespostaIlegivel();
  return obj as Record<string, unknown>;
}
