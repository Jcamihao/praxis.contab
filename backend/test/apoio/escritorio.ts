// Apoio dos testes de auth e modulos: prepara escritorios com o praxis_owner (que contorna a RLS
// do app, como em rls.spec.ts) e faz login pelo HTTP real. Exige o Postgres do docker-compose no ar.
import { randomUUID } from 'crypto';
import type { Server } from 'http';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { TenantPrismaService } from '../../src/prisma/tenant-prisma.service';

export const ORIGEM = 'http://localhost:4200';
export const SENHA = 'senha-de-teste-123';

function variavelObrigatoria(nome: string): string {
  const valor = process.env[nome];
  if (!valor) {
    throw new Error(
      `${nome} ausente: suba o banco e exporte o .env (ver backend/README.md, "Testes de RLS")`,
    );
  }
  return valor;
}

const owner = new PrismaClient({
  datasourceUrl: variavelObrigatoria('DATABASE_URL_OWNER'),
});
const tenantOwner = new TenantPrismaService(owner);
const criados: string[] = [];

export type ModuloDeTeste = { modulo: string; ativo: boolean };
export type EscritorioDeTeste = {
  id: string;
  usuarioId: string;
  email: string;
  senha: string;
};

// Escritorio com um usuario (senha SENHA) e os modulos dados. bcrypt com custo 4 so para o teste ser rapido.
export async function criarEscritorio(
  modulos: ModuloDeTeste[] = [],
): Promise<EscritorioDeTeste> {
  const id = randomUUID();
  const usuarioId = randomUUID();
  const email = `${randomUUID()}@teste.praxis`;
  const senhaHash = await bcrypt.hash(SENHA, 4);
  await tenantOwner.comEscritorio(id, async (tx) => {
    await tx.escritorio.create({
      data: { id, nome: `Escritorio ${id.slice(0, 8)}` },
    });
    await tx.usuario.create({
      data: { id: usuarioId, escritorioId: id, email, senhaHash },
    });
    for (const m of modulos) {
      await tx.moduloContratado.create({
        data: { escritorioId: id, modulo: m.modulo, ativo: m.ativo },
      });
    }
  });
  criados.push(id);
  return { id, usuarioId, email, senha: SENHA };
}

// Apaga os escritorios criados por este processo de teste (dono, na ordem das FKs).
export async function apagarEscritorios(): Promise<void> {
  for (const id of criados.splice(0)) {
    await tenantOwner.comEscritorio(id, async (tx) => {
      await tx.moduloContratado.deleteMany();
      await tx.usuario.deleteMany();
      await tx.escritorio.deleteMany();
    });
  }
}

// Remove so o usuario (o escritorio fica), para testar sessao com JWT de usuario que nao existe mais.
export async function apagarUsuario(
  escritorioId: string,
  usuarioId: string,
): Promise<void> {
  await tenantOwner.comEscritorio(escritorioId, (tx) =>
    tx.usuario.delete({ where: { id: usuarioId } }),
  );
}

export async function desconectarOwner(): Promise<void> {
  await owner.$disconnect();
}

export type Sessao = { cookie: string; csrf: string };

// Login pelo HTTP real. Devolve o cabecalho Cookie pronto e o token CSRF.
export async function entrar(
  http: Server,
  usuario: Pick<EscritorioDeTeste, 'email' | 'senha'>,
  origem: string = ORIGEM,
): Promise<Sessao> {
  const res = await request(http)
    .post('/auth/login')
    .set('Origin', origem)
    .send({ email: usuario.email, senha: usuario.senha })
    .expect(204);
  return sessaoDe(res.headers['set-cookie'] as unknown as string[]);
}

export function sessaoDe(setCookie: string[]): Sessao {
  const pares = setCookie.map((c) => c.split(';')[0]);
  const csrf = pares.find((p) => p.startsWith('praxis_csrf='))?.slice(12) ?? '';
  return { cookie: pares.join('; '), csrf };
}
