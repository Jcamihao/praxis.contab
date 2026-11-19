import { readdirSync, readFileSync, statSync } from 'fs';
import { dirname, join, posix, relative, resolve, sep } from 'path';

// Regra: cada pasta de src/ e um modulo. Import entre pastas so pode apontar para o index.ts
// da pasta de destino (ou a propria pasta, sem index). Arquivo solto em src/ (main, env...) nao e modulo.
// Devolve as violacoes como 'arquivo -> import'. Lista vazia = regra cumprida.
export function verificarFronteiras(raizSrc: string): string[] {
  const pastas = readdirSync(raizSrc, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  const violacoes: string[] = [];

  for (const pasta of pastas) {
    for (const arquivo of listarTs(join(raizSrc, pasta))) {
      const conteudo = readFileSync(arquivo, 'utf8');
      for (const importacao of importacoes(conteudo)) {
        const alvo = alvoRelativoASrc(raizSrc, arquivo, importacao);
        if (alvo === undefined) continue;
        const destino = alvo.split(posix.sep)[0];
        if (destino === pasta || !pastas.includes(destino)) continue;
        if (alvo === destino || alvo === `${destino}/index`) continue;
        violacoes.push(
          `${relative(raizSrc, arquivo).split(sep).join(posix.sep)} -> ${importacao}`,
        );
      }
    }
  }
  return violacoes;
}

// Caminho do alvo relativo a raizSrc, sem extensao. Cobre import relativo e o atalho 'src/...'
// (tsconfig tem baseUrl './'). Pacote de node_modules (e o que nao resolve para dentro de src): undefined.
function alvoRelativoASrc(
  raizSrc: string,
  arquivo: string,
  importacao: string,
): string | undefined {
  let alvo: string;
  if (/^\.{1,2}\//.test(importacao)) {
    alvo = relative(raizSrc, resolve(dirname(arquivo), importacao));
  } else if (importacao.startsWith('src/')) {
    alvo = importacao.slice('src/'.length);
  } else {
    return undefined;
  }
  return alvo
    .split(sep)
    .join(posix.sep)
    .replace(/\.(?:js|ts)$/, '');
}

function listarTs(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) return listarTs(caminho);
    return nome.endsWith('.ts') ? [caminho] : [];
  });
}

// Especificadores de import, export from, import(), require(), import x = require() e jest.*(...) (mock,
// requireActual, doMock...), com aspas simples, duplas ou crase. Template com ${} entra como texto:
// '../prisma/${x}' vira o segmento '${x}' dentro de prisma, ou seja, arquivo interno.
function importacoes(conteudo: string): string[] {
  const padrao =
    /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bjest\.\w+\s*\(\s*|\bimport\s*)(?:'([^']+)'|"([^"]+)"|`([^`]+)`)/g;
  return [...conteudo.matchAll(padrao)].map((m) => m[1] ?? m[2] ?? m[3]);
}
