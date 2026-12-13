import type { EnvelopeCifrado } from '../envelope';

// Cifra e decifra o segredo do certificado. O aad amarra o envelope ao escritorio e ao cliente.
export interface CifradorSegredo {
  cifrar(texto: Buffer, aad: string): Promise<EnvelopeCifrado>;
  decifrar(envelope: EnvelopeCifrado, aad: string): Promise<Buffer>;
}
