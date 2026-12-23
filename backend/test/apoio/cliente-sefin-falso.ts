import type {
  ClienteSefin,
  ConsultaDps,
  ConsultaEventoCancelamento,
  ResultadoEnvio,
  ResultadoEvento,
} from '../../src/emissao/dominio/portas/cliente-sefin';
import type { RegistroChamadas } from './registro-chamadas';

export class ClienteSefinFalso implements ClienteSefin {
  private respostaEnvio: () => Promise<ResultadoEnvio> = () =>
    Promise.resolve({ tipo: 'INCERTA' });
  private respostaConsulta: () => Promise<ConsultaDps> = () =>
    Promise.resolve({ existe: false });
  private respostaEvento: () => Promise<ResultadoEvento> = () =>
    Promise.resolve({ tipo: 'INCERTO' });
  private respostaConsultaEvento: () => Promise<ConsultaEventoCancelamento> =
    () => Promise.resolve({ confirmado: false });

  constructor(private readonly registro: RegistroChamadas) {}

  respondeEnvio(resultado: ResultadoEnvio): void {
    this.respostaEnvio = () => Promise.resolve(resultado);
  }

  falhaEnvio(erro: Error): void {
    this.respostaEnvio = () => Promise.reject(erro);
  }

  respondeConsulta(consulta: ConsultaDps): void {
    this.respostaConsulta = () => Promise.resolve(consulta);
  }

  falhaConsulta(erro: Error): void {
    this.respostaConsulta = () => Promise.reject(erro);
  }

  respondeEvento(resultado: ResultadoEvento): void {
    this.respostaEvento = () => Promise.resolve(resultado);
  }

  falhaEvento(erro: Error): void {
    this.respostaEvento = () => Promise.reject(erro);
  }

  respondeConsultaEvento(confirmado: boolean): void {
    this.respostaConsultaEvento = () => Promise.resolve({ confirmado });
  }

  falhaConsultaEvento(erro: Error): void {
    this.respostaConsultaEvento = () => Promise.reject(erro);
  }

  enviarDps(): Promise<ResultadoEnvio> {
    this.registro.registrar('enviar');
    return this.respostaEnvio();
  }

  consultarPorDps(): Promise<ConsultaDps> {
    this.registro.registrar('consultar');
    return this.respostaConsulta();
  }

  enviarEvento(): Promise<ResultadoEvento> {
    this.registro.registrar('enviar-evento');
    return this.respostaEvento();
  }

  consultarEventoCancelamento(): Promise<ConsultaEventoCancelamento> {
    this.registro.registrar('consultar-evento');
    return this.respostaConsultaEvento();
  }
}
