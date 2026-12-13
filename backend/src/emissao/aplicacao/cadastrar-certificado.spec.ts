import { gerarPfx } from '../../../test/apoio/certificado-teste';
import { PrismaService, TenantPrismaService } from '../../prisma';
import {
  admin,
  chaveMestraTeste,
  criarEscritorioComCliente,
  desconectarEmissaoDeTeste,
  limparEmissaoDeTeste,
  linhaCrua,
  relogioFixo,
} from '../../../test/apoio/emissao-apoio';
import {
  CertificadoInvalido,
  CertificadoVencido,
  CnpjDoCertificadoDiferente,
} from '../dominio/erros';
import { CifradorEnvelope } from '../infra/chaves/cifrador-envelope';
import { LeitorPfx } from '../infra/certificados/leitor-pfx';
import { CofreCertificadosCifrado } from '../infra/certificados/cofre-certificados';
import { RepositorioCertificadosPrisma } from '../infra/persistencia/repositorio-certificados-prisma';
import { CadastrarCertificado } from './cadastrar-certificado';

jest.setTimeout(60000);

const SENHA = 'senha-secreta-de-teste-9';
const CNPJ = '12345678000195';
const AGORA = new Date();

const app = new PrismaService();
const tenant = new TenantPrismaService(app);
const provedor = chaveMestraTeste();
const cifrador = new CifradorEnvelope(provedor);
const repositorio = new RepositorioCertificadosPrisma(tenant);

function casoDeUso(): CadastrarCertificado {
  return new CadastrarCertificado(
    new LeitorPfx(),
    repositorio,
    cifrador,
    relogioFixo(AGORA),
  );
}

async function cadastrar(
  escritorioId: string,
  clienteId: string,
  pfx: Buffer,
  cnpjCliente = CNPJ,
) {
  return casoDeUso().executar({
    escritorioId,
    clienteId,
    cnpjCliente,
    pfx,
    senha: SENHA,
  });
}

describe('CadastrarCertificado (Postgres real)', () => {
  beforeAll(async () => {
    await app.$connect();
  });
  afterAll(async () => {
    await limparEmissaoDeTeste();
    await app.$disconnect();
    await desconectarEmissaoDeTeste();
  });

  it('cadastro valido devolve o resumo e grava so o envelope cifrado', async () => {
    const e = await criarEscritorioComCliente(CNPJ);
    const pfx = gerarPfx({
      senha: SENHA,
      titular: 'Empresa de Teste LTDA',
      cnpj: CNPJ,
      validoAte: new Date('2030-01-01T00:00:00Z'),
    });

    const resultado = await cadastrar(e.id, e.clienteId, pfx);

    expect(resultado.titular).toBe('Empresa de Teste LTDA');
    expect(resultado.validoAte.getTime()).toBe(
      new Date('2030-01-01T00:00:00Z').getTime(),
    );
    expect(resultado.impressaoDigital).toMatch(/^[0-9a-f]{64}$/);
    const linha = await linhaCrua(e.id, e.clienteId);
    expect(linha?.cnpj).toBe(CNPJ);
  });

  it('nenhuma coluna guarda o PFX, a senha ou o PFX em base64 em claro', async () => {
    const e = await criarEscritorioComCliente(CNPJ);
    const pfx = gerarPfx({
      senha: SENHA,
      titular: 'Empresa de Teste LTDA',
      cnpj: CNPJ,
    });
    await cadastrar(e.id, e.clienteId, pfx);

    const linha = await linhaCrua(e.id, e.clienteId);
    const bytesDoBanco: Buffer[] = [
      linha!.dekCifrada,
      linha!.iv,
      linha!.tag,
      linha!.segredoCifrado,
      Buffer.from(linha!.titular),
      Buffer.from(linha!.impressaoDigital),
    ].map((b) => Buffer.from(b));
    const procurados = [
      pfx,
      Buffer.from(SENHA),
      Buffer.from(pfx.toString('base64')),
      Buffer.from(pfx.subarray(0, 64)),
    ];
    for (const coluna of bytesDoBanco) {
      for (const procurado of procurados) {
        expect(coluna.includes(procurado)).toBe(false);
      }
    }
    // Uma linha inteira em JSON (todos os campos) tambem nao pode conter a senha.
    const texto = JSON.stringify(linha, (_k, v: unknown) =>
      v instanceof Uint8Array ? Buffer.from(v).toString('base64') : v,
    );
    expect(texto).not.toContain(SENHA);
    expect(texto).not.toContain(pfx.toString('base64'));
  });

  it.each([
    [
      'certificado vencido',
      () =>
        gerarPfx({
          senha: SENHA,
          cnpj: CNPJ,
          validoAte: new Date('2020-01-01T00:00:00Z'),
        }),
      CNPJ,
      CertificadoVencido,
    ],
    [
      'CNPJ diferente do cliente',
      () => gerarPfx({ senha: SENHA, cnpj: '99999999000191' }),
      CNPJ,
      CnpjDoCertificadoDiferente,
    ],
    [
      'arquivo corrompido',
      () => Buffer.from('lixo que nao e pfx'),
      CNPJ,
      CertificadoInvalido,
    ],
  ])(
    '%s lanca o erro de dominio e nao grava nada',
    async (_nome, gerar, cnpjCliente, erro) => {
      const e = await criarEscritorioComCliente(CNPJ);

      await expect(
        cadastrar(e.id, e.clienteId, gerar(), cnpjCliente),
      ).rejects.toBeInstanceOf(erro);

      expect(await linhaCrua(e.id, e.clienteId)).toBeNull();
    },
  );

  it('senha errada lanca CertificadoInvalido e nao grava nada', async () => {
    const e = await criarEscritorioComCliente(CNPJ);
    const pfx = gerarPfx({ senha: 'outra-senha', cnpj: CNPJ });

    await expect(cadastrar(e.id, e.clienteId, pfx)).rejects.toBeInstanceOf(
      CertificadoInvalido,
    );

    expect(await linhaCrua(e.id, e.clienteId)).toBeNull();
  });

  it('recadastrar substitui o certificado anterior (uma linha, dados novos)', async () => {
    const e = await criarEscritorioComCliente(CNPJ);
    await cadastrar(
      e.id,
      e.clienteId,
      gerarPfx({ senha: SENHA, titular: 'Antigo LTDA', cnpj: CNPJ }),
    );
    await cadastrar(
      e.id,
      e.clienteId,
      gerarPfx({ senha: SENHA, titular: 'Novo LTDA', cnpj: CNPJ }),
    );

    const linhas = await admin.emissaoCertificado.findMany({
      where: { escritorioId: e.id, clienteId: e.clienteId },
    });
    expect(linhas).toHaveLength(1);
    expect(linhas[0].titular).toBe('Novo LTDA');
  });

  it('o cofre abre o PFX original depois do cadastro (sanidade do envelope)', async () => {
    const e = await criarEscritorioComCliente(CNPJ);
    const pfx = gerarPfx({
      senha: SENHA,
      titular: 'Empresa de Teste LTDA',
      cnpj: CNPJ,
    });
    await cadastrar(e.id, e.clienteId, pfx);

    const cofre = new CofreCertificadosCifrado(repositorio, cifrador);
    const material = await cofre.abrir(e.id, e.clienteId);
    expect(material.pfx.equals(pfx)).toBe(true);
    expect(material.senha).toBe(SENHA);
    material.limpar();
  });
});
