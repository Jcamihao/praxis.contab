import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { EnvelopeInvalido } from '../../dominio/erros';
import type { ProvedorChaveMestra } from '../../dominio/portas/provedor-chave-mestra';

// Envelope por certificado: DEK aleatoria (AES-256-GCM) cifra o texto; a DEK e cifrada pelo provedor.
// AAD (escritorioId:clienteId) amarra o envelope ao dono: outro contexto nao decifra.
export type EnvelopeCifrado = {
  idChave: string;
  dekCifrada: Buffer;
  iv: Buffer;
  tag: Buffer;
  dados: Buffer;
};

const ALGORITMO = 'aes-256-gcm';
const TAMANHO_DEK = 32;
const TAMANHO_IV = 12;
const TAMANHO_TAG = 16;

export async function cifrarEnvelope(
  provedor: ProvedorChaveMestra,
  texto: Buffer,
  aad: string,
): Promise<EnvelopeCifrado> {
  const dek = randomBytes(TAMANHO_DEK);
  try {
    const iv = randomBytes(TAMANHO_IV);
    const cifra = createCipheriv(ALGORITMO, dek, iv);
    cifra.setAAD(Buffer.from(aad));
    const dados = Buffer.concat([cifra.update(texto), cifra.final()]);
    return {
      idChave: provedor.idChave,
      dekCifrada: await provedor.cifrar(dek),
      iv,
      tag: cifra.getAuthTag(),
      dados,
    };
  } finally {
    dek.fill(0);
  }
}

export async function decifrarEnvelope(
  provedor: ProvedorChaveMestra,
  envelope: EnvelopeCifrado,
  aad: string,
): Promise<Buffer> {
  const dek = await provedor.decifrar(envelope.dekCifrada);
  try {
    return decifrarComDek(dek, envelope, aad);
  } finally {
    dek.fill(0);
  }
}

function decifrarComDek(
  dek: Buffer,
  envelope: EnvelopeCifrado,
  aad: string,
): Buffer {
  // GCM aceitaria tag truncada (4 bytes) se ninguem checar: tamanho exato antes de decifrar.
  if (
    envelope.iv.length !== TAMANHO_IV ||
    envelope.tag.length !== TAMANHO_TAG
  ) {
    throw new EnvelopeInvalido();
  }
  try {
    const decifra = createDecipheriv(ALGORITMO, dek, envelope.iv, {
      authTagLength: TAMANHO_TAG,
    });
    decifra.setAAD(Buffer.from(aad));
    decifra.setAuthTag(envelope.tag);
    return Buffer.concat([decifra.update(envelope.dados), decifra.final()]);
  } catch {
    throw new EnvelopeInvalido();
  }
}
