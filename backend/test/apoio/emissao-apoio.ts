// Apoio dos testes do modulo emissao. Exige o Postgres do docker-compose no ar (ver backend/README.md).
// DATABASE_URL_ADMIN: role com BYPASSRLS (superuser de dev). So testes e o comando de rotacao usam.
import { randomBytes, randomUUID } from 'crypto';
import { PrismaClient } from '@prisma/client';
import { TenantPrismaService } from '../../src/prisma/tenant-prisma.service';
import { ChaveMestraEnv } from '../../src/emissao/infra/chaves/chave-mestra-env';
import type { Relogio } from '../../src/emissao/dominio/portas/relogio';
import {
  apagarEscritorios,
  criarEscritorio,
  desconectarOwner,
  type EscritorioDeTeste,
  type ModuloDeTeste,
} from './escritorio';

function variavelObrigatoria(nome: string): string {
  const valor = process.env[nome];
  if (!valor) {
    throw new Error(
      `${nome} ausente: suba o banco e exporte o .env (ver backend/README.md, "Testes de RLS")`,
    );
  }
  return valor;
}

export const admin = new PrismaClient({
  datasourceUrl: variavelObrigatoria('DATABASE_URL_ADMIN'),
});
const owner = new PrismaClient({
  datasourceUrl: variavelObrigatoria('DATABASE_URL_OWNER'),
});
const tenantOwner = new TenantPrismaService(owner);

export type ClienteDeTeste = EscritorioDeTeste & {
  clienteId: string;
  cnpj: string;
};
const criados: string[] = [];

export function cnpjAleatorio(): string {
  return String(Math.floor(Math.random() * 1e14)).padStart(14, '0');
}

// Escritorio com um cliente (CNPJ informado ou aleatorio). Modulos padrao: emissao ativo.
export async function criarEscritorioComCliente(
  cnpj: string = cnpjAleatorio(),
  modulos: ModuloDeTeste[] = [{ modulo: 'emissao', ativo: true }],
): Promise<ClienteDeTeste> {
  const escritorio = await criarEscritorio(modulos);
  const clienteId = randomUUID();
  await tenantOwner.comEscritorio(escritorio.id, (tx) =>
    tx.cliente.create({
      data: {
        id: clienteId,
        escritorioId: escritorio.id,
        cnpj,
        razaoSocial: 'Cliente de teste',
        crt: 1,
        uf: 'SP',
        codigoUf: 35,
        municipio: 3550308,
      },
    }),
  );
  criados.push(escritorio.id);
  return { ...escritorio, clienteId, cnpj };
}

export function chaveMestraTeste(): ChaveMestraEnv {
  return new ChaveMestraEnv(randomBytes(32).toString('base64'));
}

export function relogioFixo(data: Date): Relogio {
  return { agora: () => data };
}

// Leitura crua da linha, como o admin ve (sem RLS): base para varrer bytes em claro.
export function linhaCrua(escritorioId: string, clienteId: string) {
  return admin.emissaoCertificado.findFirst({
    where: { escritorioId, clienteId },
  });
}

// Remove tudo que os testes criaram (admin primeiro: FKs de cliente e certificado).
export async function limparEmissaoDeTeste(): Promise<void> {
  for (const escritorioId of criados.splice(0)) {
    await admin.emissaoCertificado.deleteMany({ where: { escritorioId } });
    await admin.cliente.deleteMany({ where: { escritorioId } });
  }
  await apagarEscritorios();
}

export async function desconectarEmissaoDeTeste(): Promise<void> {
  await limparEmissaoDeTeste();
  await admin.$disconnect();
  await owner.$disconnect();
  await desconectarOwner();
}
