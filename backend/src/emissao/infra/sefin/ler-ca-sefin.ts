import { readFileSync } from 'fs';
import { CaSefinInvalida } from '../../dominio/erros';

const CERTIFICADO_PEM =
  /-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/;

// Le o bundle de ACs da Sefin. Erro nunca cita caminho nem conteudo.
export function lerCaSefin(caminho: string): string {
  const pem = lerArquivo(caminho);
  if (!CERTIFICADO_PEM.test(pem)) throw new CaSefinInvalida();
  return pem;
}

function lerArquivo(caminho: string): string {
  try {
    return readFileSync(caminho, 'utf8');
  } catch {
    throw new CaSefinInvalida();
  }
}
