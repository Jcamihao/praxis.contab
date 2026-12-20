import type { ValidadorXsd } from '../../src/emissao/dominio/portas/validador-xsd';
import type { RegistroChamadas } from './registro-chamadas';

export class ValidadorXsdFalso implements ValidadorXsd {
  private erro: Error | undefined;

  constructor(private readonly registro: RegistroChamadas) {}

  falharCom(erro: Error): void {
    this.erro = erro;
  }

  validar(): Promise<void> {
    this.registro.registrar('validar');
    return this.erro === undefined
      ? Promise.resolve()
      : Promise.reject(this.erro);
  }
}
