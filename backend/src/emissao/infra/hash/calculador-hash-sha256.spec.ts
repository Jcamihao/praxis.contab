import { createHash } from 'crypto';
import { CalculadorHashSha256 } from './calculador-hash-sha256';

// Vetores publicados do SHA-256 (FIPS 180-2): texto vazio e "abc".
describe('CalculadorHashSha256', () => {
  const calculador = new CalculadorHashSha256();

  it('texto vazio', () => {
    expect(calculador.sha256('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  it('vetor "abc"', () => {
    expect(calculador.sha256('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('usa UTF-8: "ç" e hash dos bytes c3 a7', () => {
    const bytesUtf8 = createHash('sha256')
      .update(Buffer.from([0xc3, 0xa7]))
      .digest('hex');
    expect(calculador.sha256('ç')).toBe(bytesUtf8);
  });
});
