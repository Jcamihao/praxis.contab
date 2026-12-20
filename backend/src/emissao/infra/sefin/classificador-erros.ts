// Falha de comunicacao com a Sefin: nunca carrega mensagem ou causa original (pode trazer dado sensivel).
export class FalhaSefinIndisponivel extends Error {
  constructor() {
    super('Falha de comunicacao com a Sefin');
    this.name = 'FalhaSefinIndisponivel';
  }
}

export type CategoriaResposta =
  | 'SUCESSO'
  | 'RECUSA'
  | 'ACESSO_NEGADO'
  | 'NAO_ENCONTRADA'
  | 'LIMITE_TAXA'
  | 'INDISPONIVEL';

export const ESPERA_PADRAO_MS = 5000;
export const TETO_ESPERA_MS = 30_000;

const SUCESSO = new Set([200, 201]);
const RECUSA = new Set([400, 409, 422]);
const ACESSO_NEGADO = new Set([401, 403]);
const SEGUNDOS = /^\d+$/;

// Status inesperado conta como indisponivel: o caminho seguro e tratar como INCERTA.
export function classificarStatus(status: number): CategoriaResposta {
  if (SUCESSO.has(status)) return 'SUCESSO';
  if (RECUSA.has(status)) return 'RECUSA';
  if (ACESSO_NEGADO.has(status)) return 'ACESSO_NEGADO';
  if (status === 404) return 'NAO_ENCONTRADA';
  if (status === 429) return 'LIMITE_TAXA';
  return 'INDISPONIVEL';
}

// So 5xx e resposta 2xx ilegivel indicam falha do servidor; 3xx e 4xx nao contam no disjuntor.
export function contaComoFalha(status: number): boolean {
  return status >= 500 || SUCESSO.has(status);
}

// Retry-After em segundos (inteiro). Data HTTP ou valor invalido usa o padrao.
export function esperaRetryAfter(valor: string | undefined): number {
  if (valor === undefined || !SEGUNDOS.test(valor)) return ESPERA_PADRAO_MS;
  return Math.min(Number(valor) * 1000, TETO_ESPERA_MS);
}
