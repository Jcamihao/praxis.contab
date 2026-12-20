import { SefinNaoConfigurada } from '../../dominio/erros';
import type { ClienteSefin } from '../../dominio/portas/cliente-sefin';
import { ClienteSefinNaoConfigurado } from './cliente-sefin-nao-configurado';

describe('ClienteSefinNaoConfigurado', () => {
  const cliente: ClienteSefin = new ClienteSefinNaoConfigurado();
  const contexto = { escritorioId: 'esc-1', clienteId: 'cli-1' };

  it('falha ao usar, citando so o nome da variavel', () => {
    expect(() => cliente.enviarDps('<DPS/>', contexto)).toThrow(
      SefinNaoConfigurada,
    );
    expect(() => cliente.enviarDps('<DPS/>', contexto)).toThrow(
      /EMISSAO_SEFIN_URL/,
    );
  });

  it('consulta e evento tambem falham', () => {
    expect(() => cliente.consultarPorDps('DPS1', contexto)).toThrow(
      SefinNaoConfigurada,
    );
    expect(() =>
      cliente.enviarEvento('A'.repeat(50), '<e/>', contexto),
    ).toThrow(SefinNaoConfigurada);
  });
});
