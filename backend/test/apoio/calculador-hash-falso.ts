import type { CalculadorHash } from '../../src/emissao/dominio/portas/calculador-hash';

export class CalculadorHashFalso implements CalculadorHash {
  sha256(texto: string): string {
    return `hash:${texto}`;
  }
}
