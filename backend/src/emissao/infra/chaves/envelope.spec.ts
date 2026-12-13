import { randomBytes } from 'crypto';
import { EnvelopeInvalido } from '../../dominio/erros';
import type { ProvedorChaveMestra } from '../../dominio/portas/provedor-chave-mestra';
import { ChaveMestraEnv } from './chave-mestra-env';
import {
  cifrarEnvelope,
  decifrarEnvelope,
  type EnvelopeCifrado,
} from './envelope';

const AAD = 'escritorio-1:cliente-1';
const TEXTO = Buffer.from('conteudo de teste do certificado');

function provedorDeTeste(): ChaveMestraEnv {
  return new ChaveMestraEnv(randomBytes(32).toString('base64'));
}

function alterarUmByte(buffer: Buffer): Buffer {
  const copia = Buffer.from(buffer);
  copia[0] ^= 0xff;
  return copia;
}

describe('envelope AES-256-GCM', () => {
  it('ida e volta devolve o texto original', async () => {
    const provedor = provedorDeTeste();

    const env = await cifrarEnvelope(provedor, TEXTO, AAD);

    expect(await decifrarEnvelope(provedor, env, AAD)).toEqual(TEXTO);
  });

  it('nao grava o texto em claro no envelope', async () => {
    const env = await cifrarEnvelope(provedorDeTeste(), TEXTO, AAD);

    expect(env.dados.includes(TEXTO)).toBe(false);
  });

  it('aad diferente falha na decifragem', async () => {
    const provedor = provedorDeTeste();
    const env = await cifrarEnvelope(provedor, TEXTO, AAD);

    await expect(
      decifrarEnvelope(provedor, env, 'escritorio-2:cliente-1'),
    ).rejects.toBeInstanceOf(EnvelopeInvalido);
  });

  it.each(['dados', 'tag', 'iv', 'dekCifrada'] as const)(
    'byte alterado em %s falha na decifragem',
    async (campo) => {
      const provedor = provedorDeTeste();
      const env = await cifrarEnvelope(provedor, TEXTO, AAD);
      const adulterado: EnvelopeCifrado = {
        ...env,
        [campo]: alterarUmByte(env[campo]),
      };

      await expect(
        decifrarEnvelope(provedor, adulterado, AAD),
      ).rejects.toBeInstanceOf(EnvelopeInvalido);
    },
  );

  it('dois envelopes do mesmo texto tem iv e DEK cifrada diferentes', async () => {
    const provedor = provedorDeTeste();

    const primeiro = await cifrarEnvelope(provedor, TEXTO, AAD);
    const segundo = await cifrarEnvelope(provedor, TEXTO, AAD);

    expect(primeiro.iv).not.toEqual(segundo.iv);
    expect(primeiro.dekCifrada).not.toEqual(segundo.dekCifrada);
  });

  it('registra o idChave do provedor no envelope', async () => {
    const provedor = provedorDeTeste();

    const env = await cifrarEnvelope(provedor, TEXTO, AAD);

    expect(env.idChave).toBe(provedor.idChave);
  });

  it('zera a DEK em claro depois de cifrar', async () => {
    const provedor = provedorDeTeste();
    let dekCapturada: Buffer | undefined;
    const espiao: ProvedorChaveMestra = {
      idChave: provedor.idChave,
      cifrar: (dek) => {
        dekCapturada = dek;
        return provedor.cifrar(dek);
      },
      decifrar: (d) => provedor.decifrar(d),
    };

    await cifrarEnvelope(espiao, TEXTO, AAD);

    expect(dekCapturada).toBeDefined();
    expect(dekCapturada?.every((byte) => byte === 0)).toBe(true);
  });

  it('mensagem de erro nao contem o texto nem a chave mestra', async () => {
    const chave = randomBytes(32).toString('base64');
    const provedor = new ChaveMestraEnv(chave);
    const env = await cifrarEnvelope(provedor, TEXTO, AAD);
    const adulterado = { ...env, dados: alterarUmByte(env.dados) };

    const erro = await decifrarEnvelope(provedor, adulterado, AAD).catch(
      (e: unknown) => e,
    );

    expect(erro).toBeInstanceOf(EnvelopeInvalido);
    expect((erro as Error).message).not.toContain(chave);
    expect((erro as Error).message).not.toContain(TEXTO.toString());
  });

  it.each([
    ['tag truncada', 'tag', 4],
    ['tag maior', 'tag', 17],
    ['tag vazia', 'tag', 0],
    ['iv curto', 'iv', 8],
    ['iv longo', 'iv', 16],
  ] as const)('%s e rejeitada antes de decifrar', async (_n, campo, tam) => {
    const provedor = provedorDeTeste();
    const env = await cifrarEnvelope(provedor, TEXTO, AAD);
    const ajustado = Buffer.alloc(tam);
    env[campo].copy(ajustado, 0, 0, Math.min(tam, env[campo].length));

    await expect(
      decifrarEnvelope(provedor, { ...env, [campo]: ajustado }, AAD),
    ).rejects.toBeInstanceOf(EnvelopeInvalido);
  });

  it('tag tem 16 bytes e iv tem 12', async () => {
    const env = await cifrarEnvelope(provedorDeTeste(), TEXTO, AAD);

    expect(env.tag.length).toBe(16);
    expect(env.iv.length).toBe(12);
  });

  it('zera a DEK em claro tambem quando a decifragem falha', async () => {
    const provedor = provedorDeTeste();
    const env = await cifrarEnvelope(provedor, TEXTO, AAD);
    let dekCapturada: Buffer | undefined;
    const espiao: ProvedorChaveMestra = {
      idChave: provedor.idChave,
      cifrar: (dek) => provedor.cifrar(dek),
      decifrar: async (d) => {
        dekCapturada = await provedor.decifrar(d);
        return dekCapturada;
      },
    };

    await expect(
      decifrarEnvelope(espiao, env, 'outro:aad'),
    ).rejects.toBeInstanceOf(EnvelopeInvalido);

    expect(dekCapturada?.every((byte) => byte === 0)).toBe(true);
  });
});
