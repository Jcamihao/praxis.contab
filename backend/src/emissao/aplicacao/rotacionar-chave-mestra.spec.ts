import { gerarPfx } from '../../../test/apoio/certificado-teste';
import { PrismaService, TenantPrismaService } from '../../prisma';
import {
  admin,
  chaveMestraTeste,
  criarEscritorioComCliente,
  desconectarEmissaoDeTeste,
  limparEmissaoDeTeste,
  linhaCrua,
} from '../../../test/apoio/emissao-apoio';
import { aadCertificado, empacotarSegredo } from '../dominio/certificado';
import { EnvelopeInvalido } from '../dominio/erros';
import type { ProvedorChaveMestra } from '../dominio/portas/provedor-chave-mestra';
import { CifradorEnvelope } from '../infra/chaves/cifrador-envelope';
import { CofreCertificadosCifrado } from '../infra/certificados/cofre-certificados';
import { RepositorioCertificadosPrisma } from '../infra/persistencia/repositorio-certificados-prisma';
import { RepositorioRotacaoPrisma } from '../infra/persistencia/repositorio-rotacao-prisma';
import { RotacionarChaveMestra } from './rotacionar-chave-mestra';

jest.setTimeout(60000);

const SENHA = 'senha-da-rotacao-9';
const CNPJ = '12345678000195';

const app = new PrismaService();
const repositorio = new RepositorioCertificadosPrisma(
  new TenantPrismaService(app),
);
const antiga = chaveMestraTeste();
const nova = chaveMestraTeste();

// Chave nova que falha na N-esima chamada de cifrar (simula queda no meio da rotacao).
function chaveQueFalhaNa(
  n: number,
  base: ProvedorChaveMestra,
): ProvedorChaveMestra {
  let chamadas = 0;
  return {
    idChave: base.idChave,
    cifrar: async (dek) => {
      chamadas += 1;
      if (chamadas === n) throw new Error('queda simulada');
      return base.cifrar(dek);
    },
    decifrar: (dekCifrada) => base.decifrar(dekCifrada),
  };
}

async function gravar(
  escritorioId: string,
  clienteId: string,
  titular: string,
  provedor = antiga,
) {
  const pfx = gerarPfx({ senha: SENHA, titular, cnpj: CNPJ });
  const envelope = await new CifradorEnvelope(provedor).cifrar(
    empacotarSegredo(pfx, SENHA),
    aadCertificado(escritorioId, clienteId),
  );
  await repositorio.salvar(escritorioId, clienteId, {
    metadados: {
      cnpj: CNPJ,
      titular,
      validoDe: new Date(0),
      validoAte: new Date('2030-01-01'),
      impressaoDigital: 'd',
    },
    envelope,
  });
  return pfx;
}

function rotacao(escritorioIds: string[]): RotacionarChaveMestra {
  return new RotacionarChaveMestra(
    new RepositorioRotacaoPrisma(admin, escritorioIds),
  );
}

describe('RotacionarChaveMestra (Postgres real)', () => {
  beforeAll(() => app.$connect());
  afterAll(async () => {
    await limparEmissaoDeTeste();
    await app.$disconnect();
    await desconectarEmissaoDeTeste();
  });

  it('apos a rotacao o PFX abre so com a chave nova e o segredo fica intacto', async () => {
    const e = await criarEscritorioComCliente(CNPJ);
    const pfx = await gravar(e.id, e.clienteId, 'Rotacionada LTDA');
    const antes = await linhaCrua(e.id, e.clienteId);

    const resultado = await rotacao([e.id]).executar({
      de: antiga,
      para: nova,
    });

    expect(resultado.recifrados).toBe(1);
    const depois = await linhaCrua(e.id, e.clienteId);
    expect(depois!.idChave).toBe(nova.idChave);
    expect(
      Buffer.from(depois!.dekCifrada).equals(Buffer.from(antes!.dekCifrada)),
    ).toBe(false);
    expect(
      Buffer.from(depois!.segredoCifrado).equals(
        Buffer.from(antes!.segredoCifrado),
      ),
    ).toBe(true);
    expect(Buffer.from(depois!.iv).equals(Buffer.from(antes!.iv))).toBe(true);
    expect(Buffer.from(depois!.tag).equals(Buffer.from(antes!.tag))).toBe(true);

    const material = await new CofreCertificadosCifrado(
      repositorio,
      new CifradorEnvelope(nova),
    ).abrir(e.id, e.clienteId);
    expect(material.pfx.equals(pfx)).toBe(true);
    material.limpar();
    await expect(
      new CofreCertificadosCifrado(
        repositorio,
        new CifradorEnvelope(antiga),
      ).abrir(e.id, e.clienteId),
    ).rejects.toBeInstanceOf(EnvelopeInvalido);
  });

  it('reexecutar a rotacao e segura: os ja trocados sao pulados', async () => {
    const e = await criarEscritorioComCliente(CNPJ);
    await gravar(e.id, e.clienteId, 'Reexecutada LTDA');
    await rotacao([e.id]).executar({ de: antiga, para: nova });

    const segunda = await rotacao([e.id]).executar({ de: antiga, para: nova });

    expect(segunda.recifrados).toBe(0);
  });

  it('queda no meio nao deixa certificado ilegivel: cada um abre com a chave antiga ou a nova', async () => {
    const a = await criarEscritorioComCliente(CNPJ);
    const b = await criarEscritorioComCliente(CNPJ);
    const pfxA = await gravar(a.id, a.clienteId, 'Primeiro LTDA');
    const pfxB = await gravar(b.id, b.clienteId, 'Segundo LTDA');

    await expect(
      rotacao([a.id, b.id]).executar({
        de: antiga,
        para: chaveQueFalhaNa(2, nova),
      }),
    ).rejects.toThrow('queda simulada');

    const cofreAntiga = new CofreCertificadosCifrado(
      repositorio,
      new CifradorEnvelope(antiga),
    );
    const cofreNova = new CofreCertificadosCifrado(
      repositorio,
      new CifradorEnvelope(nova),
    );
    for (const [e, pfx] of [
      [a, pfxA],
      [b, pfxB],
    ] as const) {
      const abertoComAntiga = await cofreAntiga
        .abrir(e.id, e.clienteId)
        .catch(() => null);
      const abertoComNova = await cofreNova
        .abrir(e.id, e.clienteId)
        .catch(() => null);
      expect(abertoComAntiga !== null || abertoComNova !== null).toBe(true);
      expect((abertoComAntiga ?? abertoComNova)!.pfx.equals(pfx)).toBe(true);
    }

    const retomada = await rotacao([a.id, b.id]).executar({
      de: antiga,
      para: nova,
    });
    expect(retomada.recifrados).toBe(1);
    const material = await cofreNova.abrir(b.id, b.clienteId);
    expect(material.pfx.equals(pfxB)).toBe(true);
    material.limpar();
  });

  it('recadastro concorrente no meio da rotacao nao e sobrescrito (DEK nova e preservada)', async () => {
    const e = await criarEscritorioComCliente(CNPJ);
    await gravar(e.id, e.clienteId, 'Antigo LTDA');
    let recadastrado: Buffer | undefined;
    const deComRecadastro: ProvedorChaveMestra = {
      idChave: antiga.idChave,
      cifrar: (dek) => antiga.cifrar(dek),
      decifrar: async (dekCifrada) => {
        recadastrado ??= await gravar(e.id, e.clienteId, 'Novo LTDA');
        return antiga.decifrar(dekCifrada);
      },
    };

    const resultado = await rotacao([e.id]).executar({
      de: deComRecadastro,
      para: nova,
    });

    expect(resultado.recifrados).toBe(0);
    const material = await new CofreCertificadosCifrado(
      repositorio,
      new CifradorEnvelope(antiga),
    ).abrir(e.id, e.clienteId);
    expect(material.pfx.equals(recadastrado!)).toBe(true);
    material.limpar();
  });
});
