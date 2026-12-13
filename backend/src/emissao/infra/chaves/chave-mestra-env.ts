import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'crypto';
import {
  ChaveMestraAusente,
  ChaveMestraInvalida,
  EnvelopeInvalido,
} from '../../dominio/erros';
import type { ProvedorChaveMestra } from '../../dominio/portas/provedor-chave-mestra';

const TAMANHO_CHAVE = 32;
const TAMANHO_IV = 12;
const TAMANHO_TAG = 16;
const ALGORITMO = 'aes-256-gcm';
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

// Le EMISSAO_CHAVE_MESTRA (base64 de 32 bytes). Ausente so falha no uso: a subida do app segue sem ela.
// Formato da DEK cifrada: iv | tag | cifrado.
export class ChaveMestraEnv implements ProvedorChaveMestra {
  private readonly chave: Buffer | undefined;

  constructor(valorBase64: string | undefined) {
    this.chave =
      valorBase64 === undefined ? undefined : decodificarChave(valorBase64);
  }

  get idChave(): string {
    return createHash('sha256')
      .update(this.chaveObrigatoria())
      .digest('hex')
      .slice(0, 16);
  }

  cifrar(dek: Buffer): Promise<Buffer> {
    return Promise.resolve().then(() =>
      cifrarComChave(this.chaveObrigatoria(), dek),
    );
  }

  decifrar(dekCifrada: Buffer): Promise<Buffer> {
    return Promise.resolve().then(() =>
      decifrarComChave(this.chaveObrigatoria(), dekCifrada),
    );
  }

  private chaveObrigatoria(): Buffer {
    if (this.chave === undefined) {
      throw new ChaveMestraAusente();
    }
    return this.chave;
  }
}

function cifrarComChave(chave: Buffer, dek: Buffer): Buffer {
  const iv = randomBytes(TAMANHO_IV);
  const cifra = createCipheriv(ALGORITMO, chave, iv);
  const dados = Buffer.concat([cifra.update(dek), cifra.final()]);
  return Buffer.concat([iv, cifra.getAuthTag(), dados]);
}

function decifrarComChave(chave: Buffer, dekCifrada: Buffer): Buffer {
  if (dekCifrada.length <= TAMANHO_IV + TAMANHO_TAG) {
    throw new EnvelopeInvalido();
  }
  const iv = dekCifrada.subarray(0, TAMANHO_IV);
  const tag = dekCifrada.subarray(TAMANHO_IV, TAMANHO_IV + TAMANHO_TAG);
  const dados = dekCifrada.subarray(TAMANHO_IV + TAMANHO_TAG);
  const decifra = createDecipheriv(ALGORITMO, chave, iv);
  decifra.setAuthTag(tag);
  try {
    return Buffer.concat([decifra.update(dados), decifra.final()]);
  } catch {
    throw new EnvelopeInvalido();
  }
}

function decodificarChave(valorBase64: string): Buffer {
  const chave = Buffer.from(valorBase64, 'base64');
  // Ida e volta exata: rejeita lixo, espaco, base64url e bits finais nao canonicos.
  const canonico =
    BASE64.test(valorBase64) && chave.toString('base64') === valorBase64;
  if (!canonico || chave.length !== TAMANHO_CHAVE) {
    throw new ChaveMestraInvalida();
  }
  return chave;
}
