import { comparar } from './comparador';

// Valores monetários como string decimal: nunca float. A borda é 0.01 (inclusive).
describe('comparar', () => {
  it('diferença menor que 0.01 é ok', () => {
    expect(comparar('10.00', '10.004')).toEqual({ estado: 'ok' });
  });

  it('diferença de exatamente 0.01 é divergente, com sinal (calculado - nota)', () => {
    expect(comparar('10.00', '10.01')).toEqual({
      estado: 'divergente',
      diferenca: '0.01',
    });
  });

  it('diferença negativa de 0.01 também é divergente, com sinal negativo', () => {
    expect(comparar('10.01', '10.00')).toEqual({
      estado: 'divergente',
      diferenca: '-0.01',
    });
  });

  it('0.00999 é ok (logo abaixo da borda)', () => {
    expect(comparar('10.00000', '10.00999')).toEqual({ estado: 'ok' });
  });

  it('nota ausente é simulado', () => {
    expect(comparar(undefined, '5.00')).toEqual({ estado: 'simulado' });
  });

  it('calculado ausente é simulado, sem diferença', () => {
    expect(comparar('5.00', undefined)).toEqual({ estado: 'simulado' });
  });

  it('valor fora do formato decimal não compara (simulado)', () => {
    expect(comparar('abc', '5.00')).toEqual({ estado: 'simulado' });
    expect(comparar('1e3', '1000.00')).toEqual({ estado: 'simulado' });
  });

  it('preserva o formato decimal da string (42.24 não vira 42.2)', () => {
    expect(comparar('42.24', '42.24')).toEqual({ estado: 'ok' });
    expect(comparar('42.20', '42.2')).toEqual({ estado: 'ok' });
    expect(comparar('42.2', '42.24')).toEqual({
      estado: 'divergente',
      diferenca: '0.04',
    });
    expect(comparar('42.20', '42.25')).toEqual({
      estado: 'divergente',
      diferenca: '0.05',
    });
  });
});
