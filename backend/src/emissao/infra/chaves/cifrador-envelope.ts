import type { CifradorSegredo } from '../../dominio/portas/cifrador-segredo';
import type { EnvelopeCifrado } from '../../dominio/envelope';
import type { ProvedorChaveMestra } from '../../dominio/portas/provedor-chave-mestra';
import { cifrarEnvelope, decifrarEnvelope } from './envelope';

export class CifradorEnvelope implements CifradorSegredo {
  constructor(private readonly provedor: ProvedorChaveMestra) {}

  cifrar(texto: Buffer, aad: string): Promise<EnvelopeCifrado> {
    return cifrarEnvelope(this.provedor, texto, aad);
  }

  decifrar(envelope: EnvelopeCifrado, aad: string): Promise<Buffer> {
    return decifrarEnvelope(this.provedor, envelope, aad);
  }
}
