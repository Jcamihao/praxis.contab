import { NumeroDpsInvalido, SerieInvalida } from '../erros';
import { NumeroDps, Serie } from './numero-dps';

describe('NumeroDps', () => {
  it.each([1, 999999999999999])('aceita %p', (valor) => {
    expect(NumeroDps.de(valor).valor).toBe(valor);
  });

  it.each([0, -1, 1.5, 1000000000000000, Number.NaN])(
    'rejeita %p com erro de dominio',
    (valor) => {
      expect(() => NumeroDps.de(valor)).toThrow(NumeroDpsInvalido);
    },
  );

  it('e imutavel', () => {
    expect(Object.isFrozen(NumeroDps.de(7))).toBe(true);
  });
});

describe('Serie', () => {
  it.each(['1', '9999', '00001', '12345', '80000'])('aceita %p', (valor) => {
    expect(Serie.de(valor).valor).toBe(valor);
  });

  it.each(['', '90000', '123456', 'A1', ' 1', '1 '])(
    'rejeita %p com erro de dominio',
    (valor) => {
      expect(() => Serie.de(valor)).toThrow(SerieInvalida);
    },
  );

  it('e imutavel', () => {
    expect(Object.isFrozen(Serie.de('1'))).toBe(true);
  });
});
