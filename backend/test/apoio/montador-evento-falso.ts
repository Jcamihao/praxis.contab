import type { DadosEventoCancelamento } from '../../src/emissao/dominio/cancelamento';
import type { MontadorEventoCancelamento } from '../../src/emissao/dominio/portas/montador-evento';
import type { RegistroChamadas } from './registro-chamadas';

export const XML_EVENTO_SEGREDO =
  '<infPedReg Id="PRE-SEGREDO">EVENTO-SEGREDO-TESTE</infPedReg>';

export class MontadorEventoFalso implements MontadorEventoCancelamento {
  private erro: Error | undefined;
  private dados: DadosEventoCancelamento | undefined;

  constructor(private readonly registro: RegistroChamadas) {}

  falharCom(erro: Error): void {
    this.erro = erro;
  }

  ultimoDados(): DadosEventoCancelamento | undefined {
    return this.dados;
  }

  montar(dados: DadosEventoCancelamento): string {
    this.registro.registrar('montar-evento');
    this.dados = dados;
    if (this.erro !== undefined) throw this.erro;
    return XML_EVENTO_SEGREDO;
  }
}
