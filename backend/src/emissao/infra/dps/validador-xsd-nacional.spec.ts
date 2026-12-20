import { DpsInvalida } from '../../dominio/dps';
import {
  dadosDpsComDescricaoEspecial,
  dadosDpsComTomadorCpf,
  dadosDpsMei,
  dadosDpsSimplesComTomadorCnpj,
} from '../../../../test/apoio/dados-dps';
import { MontadorDpsNacional } from './montador-dps-nacional';
import { ValidadorXsdNacional } from './validador-xsd-nacional';

jest.setTimeout(60000);

async function motivosDoXsd(xml: string): Promise<string[]> {
  try {
    await new ValidadorXsdNacional().validar(xml);
  } catch (erro) {
    if (erro instanceof DpsInvalida) return erro.motivos;
    throw erro;
  }
  return [];
}

describe('ValidadorXsdNacional', () => {
  const montador = new MontadorDpsNacional();

  it.each([
    ['DPS minima de MEI', dadosDpsMei()],
    [
      'Simples Nacional com tomador CNPJ e endereco',
      dadosDpsSimplesComTomadorCnpj(),
    ],
    ['tomador CPF sem endereco', dadosDpsComTomadorCpf()],
    ['descricao com caracteres especiais', dadosDpsComDescricaoEspecial()],
  ])('%s passa no XSD oficial', async (_nome, dados) => {
    expect(await motivosDoXsd(montador.montar(dados))).toEqual([]);
  });

  it('tpAmb e dhEmi trocados de ordem falham com motivo', async () => {
    const xml = montador.montar(dadosDpsMei());
    const trocado = xml.replace(
      /<tpAmb>(\d)<\/tpAmb><dhEmi>([^<]+)<\/dhEmi>/,
      '<dhEmi>$2</dhEmi><tpAmb>$1</tpAmb>',
    );

    expect(trocado).not.toBe(xml);
    expect((await motivosDoXsd(trocado)).length).toBeGreaterThan(0);
  });

  it('valor invalido em vServ falha citando o elemento', async () => {
    const xml = montador.montar(dadosDpsMei());
    const invalido = xml.replace('<vServ>100.00</vServ>', '<vServ>abc</vServ>');

    const motivos = await motivosDoXsd(invalido);

    expect(motivos.some((motivo) => motivo.includes('vServ'))).toBe(true);
  });
});
