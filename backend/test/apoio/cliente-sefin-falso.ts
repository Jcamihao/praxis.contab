import type {
  ClienteSefin,
  ConsultaDps,
  ResultadoEnvio,
  ResultadoEvento,
} from '../../src/emissao/dominio/portas/cliente-sefin';
import type { RegistroChamadas } from './registro-chamadas';

export class ClienteSefinFalso implements ClienteSefin {
  private respostaEnvio: () => Promise<ResultadoEnvio> = () =>
    Promise.resolve({ tipo: 'INCERTA' });
  private respostaConsulta: () => Promise<ConsultaDps> = () =>
    Promise.resolve({ existe: false });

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

  enviarDps(): Promise<ResultadoEnvio> {
    this.registro.registrar('enviar');
    return this.respostaEnvio();
  }

  consultarPorDps(): Promise<ConsultaDps> {
    this.registro.registrar('consultar');
    return this.respostaConsulta();
  }

  enviarEvento(): Promise<ResultadoEvento> {
    return Promise.reject(
      new Error('enviarEvento fora do escopo da Tarefa 5a'),
    );
  }
}
