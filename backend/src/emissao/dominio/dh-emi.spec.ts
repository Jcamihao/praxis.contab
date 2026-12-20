import { dhEmiDe, formatarDhEmi } from './dh-emi';

describe('formatarDhEmi', () => {
  it('converte UTC para o horario de Brasilia com offset -03:00', () => {
    expect(formatarDhEmi(new Date('2026-12-20T13:00:00Z'))).toBe(
      '2026-12-20T10:00:00-03:00',
    );
  });

  it('vira o dia quando passa da meia-noite em Brasilia', () => {
    expect(formatarDhEmi(new Date('2026-12-21T02:30:15Z'))).toBe(
      '2026-12-20T23:30:15-03:00',
    );
  });

  it('descarta os milissegundos', () => {
    expect(formatarDhEmi(new Date('2026-12-20T13:00:00.999Z'))).toBe(
      '2026-12-20T10:00:00-03:00',
    );
  });

  it('nao aplica horario de verao', () => {
    expect(formatarDhEmi(new Date('2026-01-15T12:00:00Z'))).toBe(
      '2026-01-15T09:00:00-03:00',
    );
  });
});

describe('dhEmiDe', () => {
  it('usa o instante atual menos 60 segundos', () => {
    expect(dhEmiDe(new Date('2026-12-20T13:00:30Z'))).toBe(
      '2026-12-20T09:59:30-03:00',
    );
  });
});
