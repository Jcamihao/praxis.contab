import { existsSync } from 'fs';
import { readdir, readFile } from 'fs/promises';
import { dirname, join } from 'path';
import { validateXML } from 'xmllint-wasm';
import { DpsInvalida } from '../../dominio/dps';
import type { ValidadorXsd } from '../../dominio/portas/validador-xsd';

const PASTA_XSD_RELATIVA = join('vendor', 'xsd-sefin', '1.02');
export const ESQUEMA_DPS = 'DPS_v1.02.xsd';
export const ESQUEMA_EVENTO = 'pedRegEvento_v1.02.xsd';

type Arquivo = { fileName: string; contents: string };
type Esquemas = { principal: string; dependentes: Arquivo[] };

export class ValidadorXsdNacional implements ValidadorXsd {
  private esquemas?: Promise<Esquemas>;

  constructor(private readonly schemaPrincipal: string = ESQUEMA_DPS) {}

  async validar(xml: string): Promise<void> {
    const { principal, dependentes } = await this.carregarEsquemas();
    const resultado = await validateXML({
      xml: [{ fileName: 'dps.xml', contents: xml }],
      schema: [principal],
      preload: dependentes,
    });
    if (!resultado.valid) {
      throw new DpsInvalida(resultado.errors.map((erro) => erro.message));
    }
  }

  private carregarEsquemas(): Promise<Esquemas> {
    this.esquemas ??= lerEsquemas(this.schemaPrincipal);
    return this.esquemas;
  }
}

// Sobe a partir do arquivo ate achar vendor/: funciona em src/ (ts-jest) e em dist/src/ (build).
function pastaXsd(): string {
  let pasta = __dirname;
  while (!existsSync(join(pasta, PASTA_XSD_RELATIVA))) {
    const pai = dirname(pasta);
    if (pai === pasta) throw new Error('Pasta dos XSD da Sefin nao encontrada');
    pasta = pai;
  }
  return join(pasta, PASTA_XSD_RELATIVA);
}

async function lerEsquemas(schemaPrincipal: string): Promise<Esquemas> {
  const PASTA_XSD = pastaXsd();
  const nomes = (await readdir(PASTA_XSD)).filter((nome) =>
    nome.endsWith('.xsd'),
  );
  const arquivos = await Promise.all(
    nomes.map(async (fileName) => ({
      fileName,
      contents: await readFile(join(PASTA_XSD, fileName), 'utf8'),
    })),
  );
  return {
    principal:
      arquivos.find((a) => a.fileName === schemaPrincipal)?.contents ?? '',
    dependentes: arquivos.filter((a) => a.fileName !== schemaPrincipal),
  };
}
