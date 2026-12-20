import { readdir, readFile } from 'fs/promises';
import { join } from 'path';
import { validateXML } from 'xmllint-wasm';
import { DpsInvalida } from '../../dominio/dps';
import type { ValidadorXsd } from '../../dominio/portas/validador-xsd';

const PASTA_XSD = join(
  __dirname,
  '..',
  '..',
  '..',
  '..',
  'vendor',
  'xsd-sefin',
  '1.02',
);
const SCHEMA_PRINCIPAL = 'DPS_v1.02.xsd';

type Arquivo = { fileName: string; contents: string };
type Esquemas = { principal: string; dependentes: Arquivo[] };

export class ValidadorXsdNacional implements ValidadorXsd {
  private esquemas?: Promise<Esquemas>;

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
    this.esquemas ??= lerEsquemas();
    return this.esquemas;
  }
}

async function lerEsquemas(): Promise<Esquemas> {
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
      arquivos.find((a) => a.fileName === SCHEMA_PRINCIPAL)?.contents ?? '',
    dependentes: arquivos.filter((a) => a.fileName !== SCHEMA_PRINCIPAL),
  };
}
