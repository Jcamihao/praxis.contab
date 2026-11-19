import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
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

// Cada caso monta uma raiz temporaria com os modulos 'prisma' (com um arquivo interno e um
// subdiretorio) e 'auth', e escreve UM arquivo em auth/ com o import do caso.
describe('verificarFronteiras: formas de importar', () => {
  let raiz: string;

  beforeEach(() => {
    raiz = mkdtempSync(join(tmpdir(), 'fronteira-'));
    mkdirSync(join(raiz, 'prisma', 'sub'), { recursive: true });
    mkdirSync(join(raiz, 'auth', 'aninhado'), { recursive: true });
    writeFileSync(join(raiz, 'prisma', 'index.ts'), 'export const a = 1;\n');
    writeFileSync(join(raiz, 'prisma', 'interno.ts'), 'export const b = 1;\n');
    writeFileSync(join(raiz, 'prisma', 'sub', 'fundo.ts'), 'export {};\n');
    writeFileSync(join(raiz, 'auth', 'proprio.ts'), 'export const p = 1;\n');
  });
  afterEach(() => rmSync(raiz, { recursive: true, force: true }));

  const verificar = (arquivo: string, conteudo: string): string[] => {
    writeFileSync(join(raiz, arquivo), conteudo);
    return verificarFronteiras(raiz);
  };

  it.each([
    ['import nomeado', "import { b } from '../prisma/interno';"],
    ['import padrao com aspas duplas', 'import b from "../prisma/interno";'],
    ['import so de efeito', "import '../prisma/interno';"],
    ['import type', "import type { b } from '../prisma/interno';"],
    ['export * from', "export * from '../prisma/interno';"],
    ['export { } from', "export { b } from '../prisma/interno';"],
    [
      'arquivo em subpasta do outro modulo',
      "import { f } from '../prisma/sub/fundo';",
    ],
    [
      'import em varias linhas',
      "import {\n  b,\n} from\n  '../prisma/interno';",
    ],
    [
      'caminho que sai e volta (../auth/../prisma/x)',
      "import { b } from '../auth/../prisma/interno';",
    ],
    ['require', "const b = require('../prisma/interno');"],
    ['import x = require()', "import b = require('../prisma/interno');"],
    ['import() dinamico', "const b = await import('../prisma/interno');"],
    [
      'import() com template e variavel',
      'const b = await import(`../prisma/${nome}`);',
    ],
    ['jest.mock', "jest.mock('../prisma/interno');"],
    [
      'jest.requireActual',
      "const b = jest.requireActual('../prisma/interno');",
    ],
    [
      'atalho src/ (baseUrl do tsconfig)',
      "import { b } from 'src/prisma/interno';",
    ],
  ])('pega: %s', (_nome, conteudo) => {
    const v = verificar('auth/x.ts', conteudo);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatch(/^auth\/x\.ts -> /);
  });

  it('pega o import proibido vindo de subpasta do proprio modulo (../../prisma/interno)', () => {
    const v = verificar(
      'auth/aninhado/y.ts',
      "import { b } from '../../prisma/interno';",
    );
    expect(v).toEqual(['auth/aninhado/y.ts -> ../../prisma/interno']);
  });

  it.each([
    ['index.ts do outro modulo (../prisma)', "import { a } from '../prisma';"],
    [
      'index explicito (../prisma/index)',
      "import { a } from '../prisma/index';",
    ],
    [
      'index com extensao (../prisma/index.js)',
      "import { a } from '../prisma/index.js';",
    ],
    ['atalho src/prisma', "import { a } from 'src/prisma';"],
    ['arquivo do proprio modulo', "import { p } from './proprio';"],
    ['pacote de node_modules', "import { x } from '@nestjs/common';"],
    ['arquivo solto de src/ (env)', "import { e } from '../env';"],
    ['require do index', "const a = require('../prisma');"],
  ])('deixa passar: %s', (_nome, conteudo) => {
    expect(verificar('auth/z.ts', conteudo)).toEqual([]);
  });

  it('deixa passar subpasta do proprio modulo importando arquivo do proprio modulo', () => {
    expect(
      verificar('auth/aninhado/w.ts', "import { p } from '../proprio';"),
    ).toEqual([]);
  });
});
