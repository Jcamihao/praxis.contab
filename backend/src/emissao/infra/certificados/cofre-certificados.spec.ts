import { gerarPfx } from '../../../../test/apoio/certificado-teste';
import { PrismaService, TenantPrismaService } from '../../../prisma';
import {
  chaveMestraTeste,
  criarEscritorioComCliente,
  desconectarEmissaoDeTeste,
  limparEmissaoDeTeste,
  linhaCrua,
} from '../../../../test/apoio/emissao-apoio';
import { aadCertificado, empacotarSegredo } from '../../dominio/certificado';
import {
  CertificadoNaoCadastrado,
  EnvelopeInvalido,
} from '../../dominio/erros';
import { CifradorEnvelope } from '../chaves/cifrador-envelope';
import { RepositorioCertificadosPrisma } from '../persistencia/repositorio-certificados-prisma';
import { CofreCertificadosCifrado } from './cofre-certificados';

jest.setTimeout(60000);

const SENHA = 'senha-do-cofre-9';
const CNPJ = '12345678000195';

const app = new PrismaService();
const repositorio = new RepositorioCertificadosPrisma(
  new TenantPrismaService(app),
);
const provedor = chaveMestraTeste();
const cifrador = new CifradorEnvelope(provedor);
const cofre = new CofreCertificadosCifrado(repositorio, cifrador);

describe('CofreCertificados', () => {
  beforeAll(() => app.$connect());
  afterAll(async () => {
    await limparEmissaoDeTeste();
    await app.$disconnect();
    await desconectarEmissaoDeTeste();
  });

  it('abrir devolve o PFX e a senha originais, e limpar zera o buffer', async () => {
    const e = await criarEscritorioComCliente(CNPJ);
    const pfx = gerarPfx({ senha: SENHA, cnpj: CNPJ });
    await repositorio.salvar(e.id, e.clienteId, {
      metadados: {
        cnpj: CNPJ,
        titular: 'T',
        validoDe: new Date(0),
        validoAte: new Date(),
        impressaoDigital: 'x',
      },
      envelope: await cifrador.cifrar(
        empacotarSegredo(pfx, SENHA),
        aadCertificado(e.id, e.clienteId),
      ),
    });

    const material = await cofre.abrir(e.id, e.clienteId);
    expect(material.pfx.equals(pfx)).toBe(true);
    expect(material.senha).toBe(SENHA);

    material.limpar();
    expect(material.pfx.every((byte) => byte === 0)).toBe(true);
  });

  it('abrir certificado inexistente lanca CertificadoNaoCadastrado', async () => {
    const e = await criarEscritorioComCliente(CNPJ);
    await expect(cofre.abrir(e.id, e.clienteId)).rejects.toBeInstanceOf(
      CertificadoNaoCadastrado,
    );
  });

  it('envelope com AAD de outro cliente nao decifra', async () => {
    const e = await criarEscritorioComCliente(CNPJ);
    const outro = await criarEscritorioComCliente(CNPJ);
    const pfx = gerarPfx({ senha: SENHA, cnpj: CNPJ });
    const envelope = await cifrador.cifrar(
      empacotarSegredo(pfx, SENHA),
      aadCertificado(e.id, e.clienteId),
    );

    await expect(
      cifrador.decifrar(envelope, aadCertificado(e.id, outro.clienteId)),
    ).rejects.toBeInstanceOf(EnvelopeInvalido);
    await expect(
      cifrador.decifrar(envelope, aadCertificado(outro.id, e.clienteId)),
    ).rejects.toBeInstanceOf(EnvelopeInvalido);
    expect(await linhaCrua(e.id, e.clienteId)).toBeNull();
  });
});
