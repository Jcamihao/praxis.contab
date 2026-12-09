// Contrato público do núcleo de integração com as calculadoras RTC (Receita Federal).
// Valores monetários e alíquotas saem como string decimal copiada da resposta: nunca float.

export type Calculadora = 'REGIME_REGULAR' | 'SIMPLES_NACIONAL';

export interface ItemRtc {
  numero: number;
  ncm?: string;
  nbs?: string;
  cst: string;
  cClassTrib: string;
  baseCalculo: string;
  quantidade?: string;
  unidade?: string;
  // Usados só no Simples Nacional (crt 1). O regime regular ignora.
  cAtivSN?: string;
  pIBSSN?: string;
  pCBSSN?: string;
}

export interface BaseNfse {
  valorServico: string;
  descontoIncondicional?: string;
  vCalcReeRepRes?: string;
  vCalcDedRedIBSCBS?: string;
  iss?: string;
  pis?: string;
  cofins?: string;
}

export interface OperacaoRtc {
  id: string;
  dhFatoGerador: string;
  uf: string;
  codigoUf: number;
  municipio: number;
  crt: 1 | 3;
  tpDoc?: string;
  baseNfse?: BaseNfse;
  itens: ItemRtc[];
}

export interface ResultadoItemRtc {
  numero: number;
  estado: 'SIMULADO' | 'ERRO';
  baseCalculo?: string;
  vCbs?: string;
  vIbs?: string;
  vIs?: string;
  memoriaCalculo?: string;
  erro?: { codigo: string; descricao: string };
}

export interface ResultadoRtc {
  calculadora: Calculadora;
  versao: string;
  itens: ResultadoItemRtc[];
}

// Avisos de classificação: não mudam o estado do item. Só informam o contador.
export type CodigoAvisoClassificacao =
  'CLASSIFICACAO_INEXISTENTE' | 'NBS_INCOMPATIVEL' | 'NCM_INCOMPATIVEL';

export interface EntradaValidacaoClassificacao {
  cClassTrib: string;
  nbs?: string;
  ncm?: string;
  // AAAA-MM-DD: data do fato gerador.
  data: string;
}
