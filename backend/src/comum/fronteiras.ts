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
      for (const importacao of importacoesRelativas(conteudo)) {
        const alvo = relative(raizSrc, resolve(dirname(arquivo), importacao))
          .split(sep)
          .join(posix.sep);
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

function listarTs(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) return listarTs(caminho);
    return nome.endsWith('.ts') ? [caminho] : [];
  });
}

// Especificadores relativos de import, export from, import(), require() e jest.mock().
function importacoesRelativas(conteudo: string): string[] {
  const padrao =
    /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bjest\.mock\s*\(\s*|\bimport\s*)['"](\.{1,2}\/[^'"]+)['"]/g;
  return [...conteudo.matchAll(padrao)].map((m) => m[1]);
}
