// Tipos do importador de XML. Valores monetários, CNPJ, NCM, CST e cClassTrib saem como string
// copiada do XML (zeros à esquerda preservados). Só códigos de UF/município, número de item,
// CRT e tpNF viram number, porque o contrato do núcleo os tipa assim.

import type { BaseNfse } from '../../integracao-rtc';

export type ItemExtraido = {
  numero: number;
  ncm?: string;
  nbs?: string;
  cst?: string;
  cClassTrib?: string;
  baseCalculo?: string;
  baseOrigem?: 'vBC' | 'vProd';
  quantidade?: string;
  unidade?: string;
};

export type GrupoNota = { vCbs?: string; vIbs?: string; vIs?: string };

export type DocumentoExtraido = {
  tipo: 'NFE' | 'NFSE';
  modelo: '55' | '65' | 'NFSE';
  chaveAcesso: string;
  emitenteCnpj: string;
  crt?: 1 | 2 | 3;
  tpNF?: 0 | 1;
  uf: string;
  codigoUf: number;
  municipio: number;
  dhFatoGerador: string;
  itens: ItemExtraido[];
  gruposNota?: Record<number, GrupoNota>;
  baseNfse?: BaseNfse;
};

export type MotivoRejeicao =
  'XML_INVALIDO' | 'TIPO_NAO_SUPORTADO' | 'ARQUIVO_GRANDE';

// Mensagens fixas: nunca trazem trecho do XML, CNPJ nem caminho de arquivo.
const MENSAGEM: Record<MotivoRejeicao, string> = {
  XML_INVALIDO: 'Arquivo não é um XML válido ou não segue o layout esperado',
  TIPO_NAO_SUPORTADO:
    'Tipo de documento fiscal não suportado nesta conferência',
  ARQUIVO_GRANDE: 'Arquivo acima do limite de 5 MB',
};

export class XmlRejeitadoError extends Error {
  readonly motivo: MotivoRejeicao;

  constructor(motivo: MotivoRejeicao) {
    super(MENSAGEM[motivo]);
    this.name = 'XmlRejeitadoError';
    this.motivo = motivo;
  }
}
