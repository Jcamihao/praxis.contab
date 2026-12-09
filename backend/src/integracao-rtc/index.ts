// Única porta de entrada do módulo integracao-rtc. Ninguém de fora importa arquivo interno.
export {
  RtcFacade,
  DATA_ALIQUOTAS_OBRIGATORIAS,
  type ConfigRtc,
} from './rtc.facade';
export {
  RtcContratoError,
  RtcEntradaInvalidaError,
  RtcIndisponivelError,
} from './erros';
export type {
  Calculadora,
  BaseNfse,
  CodigoAvisoClassificacao,
  EntradaValidacaoClassificacao,
  ItemRtc,
  OperacaoRtc,
  ResultadoItemRtc,
  ResultadoRtc,
} from './tipos';
