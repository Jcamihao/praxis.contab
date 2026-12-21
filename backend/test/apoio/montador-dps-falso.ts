import type { DadosDps } from '../../src/emissao/dominio/dps';
import type { MontadorDps } from '../../src/emissao/dominio/portas/montador-dps';
import type { RegistroChamadas } from './registro-chamadas';

export const XML_SEGREDO = '<infDPS>XML-SEGREDO-TESTE</infDPS>';

export class MontadorDpsFalso implements MontadorDps {
  private erro: Error | undefined;
  private aoMontar: (() => void) | undefined;
  private dados: DadosDps | undefined;

  constructor(private readonly registro: RegistroChamadas) {}

  falharCom(erro: Error): void {
    this.erro = erro;
  }

  aoMontarFazer(acao: () => void): void {
    this.aoMontar = acao;
  }

  ultimoDados(): DadosDps | undefined {
    return this.dados;
  }

  montar(dados: DadosDps): string {
    this.registro.registrar('montar');
    this.dados = dados;
    if (this.erro !== undefined) throw this.erro;
    this.aoMontar?.();
    return XML_SEGREDO;
  }
}
