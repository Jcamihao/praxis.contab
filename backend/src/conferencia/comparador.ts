import { Prisma } from '@prisma/client';

// Comparação de valores monetários. Tudo em Decimal (string decimal de entrada, nunca float).
// A borda é inclusiva: diferença de 0.01 já é divergência.
const LIMITE = new Prisma.Decimal('0.01');
const DECIMAL = /^-?\d+(\.\d+)?$/;

export type EstadoComparacao = 'ok' | 'divergente' | 'simulado';

export type Comparacao = { estado: EstadoComparacao; diferenca?: string };

// Valor fora do formato decimal (ex.: "abc", "1e3") não é comparável.
export function ehDecimal(valor: unknown): valor is string {
  return typeof valor === 'string' && DECIMAL.test(valor);
}

// Diferença com sinal (calculado - nota), ou undefined se algum dos dois não for comparável.
export function diferencaDe(
  nota: string | undefined,
  calculado: string | undefined,
): Prisma.Decimal | undefined {
  if (!ehDecimal(nota) || !ehDecimal(calculado)) return undefined;
  return new Prisma.Decimal(calculado).minus(nota);
}

export function comparar(
  nota: string | undefined,
  calculado: string | undefined,
): Comparacao {
  const diferenca = diferencaDe(nota, calculado);
  if (!diferenca) return { estado: 'simulado' };
  if (diferenca.abs().gte(LIMITE)) {
    return { estado: 'divergente', diferenca: diferenca.toFixed() };
  }
  return { estado: 'ok' };
}
