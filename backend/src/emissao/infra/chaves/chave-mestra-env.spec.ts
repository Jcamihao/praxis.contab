import { randomBytes } from 'crypto';
import {
  ChaveMestraAusente,
  ChaveMestraInvalida,
  EnvelopeInvalido,
} from '../../dominio/erros';
import { ChaveMestraEnv } from './chave-mestra-env';

const chaveBase64 = (tamanho = 32) => randomBytes(tamanho).toString('base64');

describe('ChaveMestraEnv', () => {
  it('cifra e decifra a DEK com a chave do ambiente', async () => {
    const provedor = new ChaveMestraEnv(chaveBase64());
    const dek = randomBytes(32);

    const cifrada = await provedor.cifrar(dek);

    expect(await provedor.decifrar(cifrada)).toEqual(dek);
  });

  it('grava iv (12), tag (16) e DEK cifrada (32) em um buffer so', async () => {
    const provedor = new ChaveMestraEnv(chaveBase64());

    const cifrada = await provedor.cifrar(randomBytes(32));

    expect(cifrada.length).toBe(12 + 16 + 32);
  });

  it('usa iv novo a cada cifragem', async () => {
    const provedor = new ChaveMestraEnv(chaveBase64());
    const dek = randomBytes(32);

    const primeira = await provedor.cifrar(dek);
    const segunda = await provedor.cifrar(dek);

    expect(primeira.subarray(0, 12)).not.toEqual(segunda.subarray(0, 12));
  });

  it('nao decifra com outra chave mestra', async () => {
    const cifrada = await new ChaveMestraEnv(chaveBase64()).cifrar(
      randomBytes(32),
    );
    const outra = new ChaveMestraEnv(chaveBase64());

    await expect(outra.decifrar(cifrada)).rejects.toBeInstanceOf(
      EnvelopeInvalido,
    );
  });

  it('idChave e estavel, curto e nao contem a chave', () => {
    const chave = chaveBase64();
    const provedor = new ChaveMestraEnv(chave);

    expect(provedor.idChave).toMatch(/^[0-9a-f]{16}$/);
    expect(provedor.idChave).toBe(new ChaveMestraEnv(chave).idChave);
    expect(provedor.idChave).not.toContain(chave);
  });

  it('sem a variavel, construir nao falha e usar falha citando so o nome', async () => {
    const provedor = new ChaveMestraEnv(undefined);

    await expect(provedor.cifrar(randomBytes(32))).rejects.toThrow(
      /EMISSAO_CHAVE_MESTRA/,
    );
    await expect(provedor.cifrar(randomBytes(32))).rejects.toBeInstanceOf(
      ChaveMestraAusente,
    );
  });

  it('rejeita chave com tamanho diferente de 32 bytes sem mostrar o valor', () => {
    const curta = chaveBase64(31);

    let erro: unknown;
    try {
      new ChaveMestraEnv(curta);
    } catch (e) {
      erro = e;
    }
    expect(erro).toBeInstanceOf(ChaveMestraInvalida);
    expect((erro as Error).message).not.toContain(curta);
  });

  it('rejeita texto que nao e base64', () => {
    expect(() => new ChaveMestraEnv('nao-e-base64!!')).toThrow(
      ChaveMestraInvalida,
    );
  });

  it.each([
    ['com lixo no fim', (c: string) => `${c}\n`],
    ['com espaco no meio', (c: string) => `${c.slice(0, 10)} ${c.slice(10)}`],
    ['base64url', (c: string) => c.replace(/\+/g, '-').replace(/\//g, '_')],
    [
      'com bits finais nao canonicos',
      (c: string) => `${c.slice(0, 42)}${c[42] === 'B' ? 'C' : 'B'}=`,
    ],
  ])('rejeita base64 %s', (_nome, alterar) => {
    // chave fixa com '+' e '/' garante que base64url difere do base64
    const chave = Buffer.alloc(32, 0xfb).toString('base64');
    expect(() => new ChaveMestraEnv(alterar(chave))).toThrow(
      ChaveMestraInvalida,
    );
  });
});
