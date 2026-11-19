// Única porta de entrada do módulo integracao-rtc. Ninguém de fora importa arquivo interno.
export {
  RtcFacade,
  DATA_ALIQUOTAS_OBRIGATORIAS,
  type ConfigRtc,
} from './rtc.facade';
export { RtcContratoError, RtcIndisponivelError } from './erros';
export type {
  Calculadora,
  ItemRtc,
  OperacaoRtc,
  ResultadoItemRtc,
  ResultadoRtc,
} from './tipos';
