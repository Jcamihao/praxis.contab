import { readdirSync, readFileSync, statSync } from 'fs';
import { join, posix } from 'path';

// Regra da dependencia do modulo emissao. dominio so fala com dominio (nenhum pacote, nenhum Node built-in).
// aplicacao fala com dominio e aplicacao; nunca com infra, http, @nestjs/*, @prisma/*, fs ou crypto.
// Specs ficam de fora: a regra vale para o codigo que roda em producao.

type Arquivo = { caminho: string; conteudo: string };

const CAMADAS = ['dominio', 'aplicacao', 'infra', 'http'] as const;
const PACOTES_PROIBIDOS_EM_APLICACAO = [
  /^@nestjs\//,
  /^@prisma\//,
  /^(node:)?(fs|crypto)$/,
];

// Devolve as violacoes como 'caminho -> import'. Recebe conteudo, nao caminho: testavel em memoria.
export function verificarCamadas(arquivos: Arquivo[]): string[] {
  return arquivos.flatMap((arquivo) => violacoesDe(arquivo));
}

function violacoesDe(arquivo: Arquivo): string[] {
  const camada = camadaDe(arquivo.caminho);
  if (camada !== 'dominio' && camada !== 'aplicacao') return [];
  return especificadores(arquivo.conteudo)
    .filter((especificador) => proibido(camada, arquivo.caminho, especificador))
    .map((especificador) => `${arquivo.caminho} -> ${especificador}`);
}

function proibido(
  camada: 'dominio' | 'aplicacao',
  caminho: string,
  especificador: string,
): boolean {
  const alvo = alvoInterno(caminho, especificador);
  if (alvo !== undefined) {
    const permitidas: readonly string[] =
      camada === 'dominio' ? ['dominio'] : ['dominio', 'aplicacao'];
    return !permitidas.includes(camadaDe(alvo) ?? '');
  }
  if (camada === 'dominio') return true;
  return PACOTES_PROIBIDOS_EM_APLICACAO.some((padrao) =>
    padrao.test(especificador),
  );
}

// Caminho interno (relativo a src) de um import relativo ou do atalho 'src/...'. Fora de src: undefined.
function alvoInterno(
  caminho: string,
  especificador: string,
): string | undefined {
  if (especificador.startsWith('./') || especificador.startsWith('../')) {
    return posix.normalize(posix.join(posix.dirname(caminho), especificador));
  }
  if (especificador.startsWith('src/')) {
    return especificador.slice('src/'.length);
  }
  return undefined;
}

function camadaDe(caminho: string): (typeof CAMADAS)[number] | undefined {
  const [raiz, pasta] = caminho.split('/');
  if (raiz !== 'emissao') return undefined;
  return CAMADAS.find((camada) => camada === pasta);
}

// Import, export from, import(), require() e import x = require(), com aspas simples, duplas ou crase.
function especificadores(conteudo: string): string[] {
  const padrao =
    /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s*)(?:'([^']+)'|"([^"]+)"|`([^`]+)`)/g;
  return [...conteudo.matchAll(padrao)].map((m) => m[1] ?? m[2] ?? m[3]);
}

function lerArquivosDoModulo(raizSrc: string, pasta: string): Arquivo[] {
  return readdirSync(join(raizSrc, pasta)).flatMap((nome) => {
    const relativo = posix.join(pasta, nome);
    const absoluto = join(raizSrc, relativo);
    if (statSync(absoluto).isDirectory())
      return lerArquivosDoModulo(raizSrc, relativo);
    if (!nome.endsWith('.ts') || nome.endsWith('.spec.ts')) return [];
    return [{ caminho: relativo, conteudo: readFileSync(absoluto, 'utf8') }];
  });
}

describe('camadas do modulo emissao', () => {
  it('o codigo real de src/emissao respeita a regra da dependencia', () => {
    const arquivos = lerArquivosDoModulo(join(__dirname, '..'), 'emissao');

    expect(arquivos.length).toBeGreaterThan(0);
    expect(verificarCamadas(arquivos)).toEqual([]);
  });

  it('dominio importar outra camada e acusado (arquivo em memoria)', () => {
    const violacoes = verificarCamadas([
      {
        caminho: 'emissao/dominio/pedido.ts',
        conteudo: "import { x } from '../infra/chaves/envelope';",
      },
    ]);

    expect(violacoes).toEqual([
      'emissao/dominio/pedido.ts -> ../infra/chaves/envelope',
    ]);
  });

  it('dominio importar pacote ou Node built-in e acusado', () => {
    const violacoes = verificarCamadas([
      {
        caminho: 'emissao/dominio/valores/cnpj.ts',
        conteudo:
          "import { createHash } from 'crypto';\nimport { Injectable } from '@nestjs/common';",
      },
    ]);

    expect(violacoes).toHaveLength(2);
  });

  it('aplicacao importar infra, http, Nest, Prisma, fs ou crypto e acusado', () => {
    const violacoes = verificarCamadas([
      {
        caminho: 'emissao/aplicacao/caso.ts',
        conteudo: [
          "import { A } from '../infra/persistencia/x';",
          "import { B } from '../http/c';",
          "import { C } from '@nestjs/common';",
          "import { D } from '@prisma/client';",
          "import { readFileSync } from 'fs';",
          "import { randomBytes } from 'node:crypto';",
        ].join('\n'),
      },
    ]);

    expect(violacoes).toHaveLength(6);
  });

  it('aplicacao importar dominio e aplicacao e permitido', () => {
    const violacoes = verificarCamadas([
      {
        caminho: 'emissao/aplicacao/caso.ts',
        conteudo: [
          "import { E } from '../dominio/erros';",
          "import { F } from './outro-caso';",
        ].join('\n'),
      },
    ]);

    expect(violacoes).toEqual([]);
  });

  it('import de fora do modulo (outro modulo ou raiz de src) e acusado em aplicacao', () => {
    const violacoes = verificarCamadas([
      {
        caminho: 'emissao/aplicacao/caso.ts',
        conteudo: "import { G } from '../../conferencia/index';",
      },
    ]);

    expect(violacoes).toHaveLength(1);
  });

  it('a regra ignora arquivos fora de dominio e aplicacao', () => {
    const violacoes = verificarCamadas([
      {
        caminho: 'emissao/infra/chaves/envelope.ts',
        conteudo: "import { createCipheriv } from 'crypto';",
      },
    ]);

    expect(violacoes).toEqual([]);
  });

  it.each([
    ['import type', "import type { X } from '../infra/x';"],
    ['import de efeito colateral', "import '../infra/x';"],
    ['export from', "export * from '../infra/x';"],
    ['import dinamico', "const m = await import('../infra/x');"],
    ['require', "const m = require('../infra/x');"],
    ['import = require', "import m = require('../infra/x');"],
    ['atalho src/', "import { X } from 'src/emissao/infra/x';"],
    ['aspas duplas', 'import { X } from "../infra/x";'],
    ['crase', 'const m = require(`../infra/x`);'],
    ['multilinha', "import {\n  X,\n  Y,\n} from '../infra/x';"],
  ])('dominio: %s para infra e acusado', (_nome, conteudo) => {
    const violacoes = verificarCamadas([
      { caminho: 'emissao/dominio/a.ts', conteudo },
    ]);

    expect(violacoes).toHaveLength(1);
  });

  it('aplicacao: atalho src/ para infra e require de crypto sao acusados', () => {
    const violacoes = verificarCamadas([
      {
        caminho: 'emissao/aplicacao/caso.ts',
        conteudo:
          "import { X } from 'src/emissao/infra/x';\nconst c = require('crypto');",
      },
    ]);

    expect(violacoes).toHaveLength(2);
  });
});
