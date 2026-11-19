import { join } from 'path';
import { verificarFronteiras } from '../src/comum/fronteiras';

const SRC = join(__dirname, '..', 'src');
const FIXTURE = join(__dirname, 'fixtures', 'fronteira-violada');

describe('fronteira entre modulos de src', () => {
  it('nenhum modulo importa arquivo interno de outro (so index.ts)', () => {
    expect(verificarFronteiras(SRC)).toEqual([]);
  });

  it('a regra pega o import proibido do fixture e deixa passar o permitido', () => {
    const violacoes = verificarFronteiras(FIXTURE);
    expect(violacoes).toHaveLength(1);
    expect(violacoes[0]).toContain('auth/uso-indevido.ts');
    expect(violacoes[0]).toContain('../prisma/tenant-prisma.service');
  });
});
