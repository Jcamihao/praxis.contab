import { montarIdDps } from './id-dps';
import { NumeroDps, Serie } from './numero-dps';

describe('montarIdDps', () => {
  it('monta DPS + municipio + tipo CNPJ + CNPJ + serie + numero', () => {
    const id = montarIdDps({
      municipio: 4113700,
      cnpj: '11111111000111',
      serie: Serie.de('1'),
      numero: NumeroDps.de(1),
    });

    expect(id).toBe(
      [
        'DPS',
        '4113700',
        '2',
        '11111111000111',
        '00001',
        '000000000000001',
      ].join(''),
    );
    expect(id).toHaveLength(45);
  });

  it('completa o numero maximo com 15 digitos', () => {
    const id = montarIdDps({
      municipio: 4113700,
      cnpj: '11111111000111',
      serie: Serie.de('12345'),
      numero: NumeroDps.de(999999999999999),
    });

    expect(id.slice(-15)).toBe('999999999999999');
    expect(id).toHaveLength(45);
  });
});
