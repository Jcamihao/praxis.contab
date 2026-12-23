import { ErroDominio } from './erros';

// Cancelamento de NFS-e (evento 101101). Verificado em docs/pesquisa-sefin-nfse.md (secao 5).
export const CODIGO_EVENTO_CANCELAMENTO = '101101';
export const DESCRICAO_EVENTO_CANCELAMENTO = 'Cancelamento de NFS-e';

export type MotivoCancelamento = '1' | '2' | '9';

const MOTIVOS_VALIDOS: readonly MotivoCancelamento[] = ['1', '2', '9'];

// Justificativa vira xMotivo no evento: XSD TSMotivo exige 15 a 255 caracteres.
const JUSTIFICATIVA_MINIMO = 15;
const JUSTIFICATIVA_MAXIMO = 255;
// Mesmos caracteres proibidos do TSString (XML 1.0): o montador rejeita, nunca escapa controle.
// eslint-disable-next-line no-control-regex
const CONTROLE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;
const CHAVE_ACESSO = /^[0-9A-Z]{50}$/;

export type DadosEventoCancelamento = {
  chaveAcesso: string;
  ambiente: 'PRODUCAO' | 'PRODUCAO_RESTRITA';
  cnpjPrestador: string;
  motivoCodigo: MotivoCancelamento;
  justificativa: string;
  geradoEm: string;
};

// O que o escritorio pede; o resto (chave, cnpj, ambiente, hora) o servidor completa.
export type PedidoCancelamento = {
  motivoCodigo: string;
  justificativa: string;
};

export type CancelamentoRegistrado = {
  chaveIdempotencia: string;
  hashCorpo: string;
  motivoCodigo: MotivoCancelamento;
  justificativa: string;
};

export class CancelamentoInvalido extends ErroDominio {
  readonly codigo = 'CANCELAMENTO_INVALIDO';

  constructor(readonly motivos: string[]) {
    super(`Cancelamento inválido: ${motivos.join('; ')}`);
  }
}

export function heMotivoCancelamento(
  valor: string,
): valor is MotivoCancelamento {
  return (MOTIVOS_VALIDOS as readonly string[]).includes(valor);
}

export function motivoCancelamentoDe(valor: string): MotivoCancelamento {
  if (!heMotivoCancelamento(valor)) {
    throw new CancelamentoInvalido([
      'motivoCodigo: use 1 (erro na emissao), 2 (servico nao prestado) ou 9 (outros)',
    ]);
  }
  return valor;
}

// Trim por fora: o que vale e o que sera enviado no xMotivo.
export function exigirJustificativa(justificativa: string): string {
  const texto = justificativa.trim();
  const motivos: string[] = [];
  if (texto.length < JUSTIFICATIVA_MINIMO) {
    motivos.push(`justificativa: minimo de ${JUSTIFICATIVA_MINIMO} caracteres`);
  }
  if (texto.length > JUSTIFICATIVA_MAXIMO) {
    motivos.push(`justificativa: maximo de ${JUSTIFICATIVA_MAXIMO} caracteres`);
  }
  if (CONTROLE.test(texto))
    motivos.push('justificativa: caracteres de controle');
  if (motivos.length > 0) throw new CancelamentoInvalido(motivos);
  return texto;
}

export function validarDadosEvento(dados: DadosEventoCancelamento): void {
  const motivos: string[] = [];
  if (!CHAVE_ACESSO.test(dados.chaveAcesso))
    motivos.push('chaveAcesso: invalida');
  if (!heMotivoCancelamento(dados.motivoCodigo))
    motivos.push('motivoCodigo: invalido');
  if (!/^[0-9A-Z]{14}$/.test(dados.cnpjPrestador))
    motivos.push('cnpjPrestador: invalido');
  try {
    exigirJustificativa(dados.justificativa);
  } catch (erro) {
    if (erro instanceof CancelamentoInvalido) motivos.push(...erro.motivos);
    else throw erro;
  }
  if (motivos.length > 0) throw new CancelamentoInvalido(motivos);
}

// Hash do corpo do pedido de cancelamento (mesmo principio do hashCorpo da emissao).
export function corpoCancelamento(pedido: PedidoCancelamento): string {
  return `motivoCodigo=${pedido.motivoCodigo}\njustificativa=${pedido.justificativa.trim()}`;
}
