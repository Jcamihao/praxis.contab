import type { AssinadorXml } from '../../src/emissao/dominio/portas/assinador-xml';
import type { RegistroChamadas } from './registro-chamadas';

export class AssinadorXmlFalso implements AssinadorXml {
  private erro: Error | undefined;

  constructor(private readonly registro: RegistroChamadas) {}

  falharCom(erro: Error): void {
    this.erro = erro;
  }

  assinar(xml: string): Promise<string> {
    this.registro.registrar('assinar');
    if (this.erro !== undefined) return Promise.reject(this.erro);
    return Promise.resolve(`${xml}<Signature/>`);
  }
}
