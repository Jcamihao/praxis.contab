import { createHash } from 'crypto';
import type { CalculadorHash } from '../../dominio/portas/calculador-hash';

export class CalculadorHashSha256 implements CalculadorHash {
  sha256(texto: string): string {
    return createHash('sha256').update(texto, 'utf8').digest('hex');
  }
}
