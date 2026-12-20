import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { CaSefinInvalida } from '../../dominio/erros';
import { lerCaSefin } from './ler-ca-sefin';

const PEM = '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n';

describe('lerCaSefin', () => {
  let pasta: string;

  beforeEach(() => {
    pasta = mkdtempSync(join(tmpdir(), 'ca-sefin-'));
  });

  afterEach(() => rmSync(pasta, { recursive: true, force: true }));

  it('devolve o PEM do arquivo', () => {
    const caminho = join(pasta, 'ca.pem');
    writeFileSync(caminho, PEM);

    expect(lerCaSefin(caminho)).toBe(PEM);
  });

  it('arquivo inexistente vira CaSefinInvalida sem citar o caminho', () => {
    const caminho = join(pasta, 'nao-existe.pem');

    const erro = (() => {
      try {
        lerCaSefin(caminho);
      } catch (e) {
        return e as Error;
      }
    })();

    expect(erro).toBeInstanceOf(CaSefinInvalida);
    expect(erro?.message).not.toContain(caminho);
  });

  it('arquivo sem certificado PEM vira CaSefinInvalida sem citar o conteudo', () => {
    const caminho = join(pasta, 'lixo.pem');
    writeFileSync(caminho, 'SEGREDO-NAO-VAZAR');

    const erro = (() => {
      try {
        lerCaSefin(caminho);
      } catch (e) {
        return e as Error;
      }
    })();

    expect(erro).toBeInstanceOf(CaSefinInvalida);
    expect(erro?.message).not.toContain('SEGREDO-NAO-VAZAR');
  });
});
