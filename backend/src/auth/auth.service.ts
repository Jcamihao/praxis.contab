import { randomBytes } from 'crypto';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { ErroApi } from '../comum';
import { ModulosService } from '../modulos';
import { TenantPrismaService } from '../prisma';
import type { UsuarioAutenticado } from './jwt-auth.guard';

const CUSTO_HASH = 10;
const CREDENCIAIS_INVALIDAS = () =>
  new ErroApi(401, 'CREDENCIAIS_INVALIDAS', 'E-mail ou senha inválidos.');

// Hash de um valor aleatorio, calculado uma vez: usuario inexistente gasta o mesmo bcrypt que o real.
let hashFalso: Promise<string> | undefined;
const obterHashFalso = () =>
  (hashFalso ??= bcrypt.hash(randomBytes(16).toString('hex'), CUSTO_HASH));

@Injectable()
export class AuthService implements OnModuleInit {
  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly jwt: JwtService,
    private readonly modulos: ModulosService,
  ) {}

  // Calcula o hash falso na subida: o primeiro login de e-mail inexistente nao pode ser mais lento que os outros.
  async onModuleInit(): Promise<void> {
    await obterHashFalso();
  }

  // Devolve o JWT de acesso e o token CSRF. E-mail inexistente e senha errada: mesmo erro.
  async login(
    email: string,
    senha: string,
  ): Promise<{ acesso: string; csrf: string }> {
    const usuario = await this.tenant.comLogin(email, (tx) =>
      tx.usuario.findUnique({
        where: { email },
        select: { id: true, escritorioId: true, senhaHash: true },
      }),
    );
    const ok = await bcrypt.compare(
      senha,
      usuario?.senhaHash ?? (await obterHashFalso()),
    );
    if (!usuario || !ok) throw CREDENCIAIS_INVALIDAS();

    const acesso = await this.jwt.signAsync({
      sub: usuario.id,
      escritorioId: usuario.escritorioId,
    });
    return { acesso, csrf: randomBytes(32).toString('hex') };
  }

  // Dados do usuario da sessao, lidos dentro do escritorio do token (RLS).
  async perfil(usuario: UsuarioAutenticado): Promise<{
    id: string;
    email: string;
    escritorioId: string;
    modulos: string[];
  }> {
    const achado = await this.tenant.comEscritorio(usuario.escritorioId, (tx) =>
      tx.usuario.findUnique({
        where: { id: usuario.id },
        select: { id: true, email: true, escritorioId: true },
      }),
    );
    if (!achado) {
      throw new ErroApi(401, 'NAO_AUTENTICADO', 'Sessão ausente ou expirada.');
    }
    return {
      ...achado,
      modulos: await this.modulos.listarAtivos(achado.escritorioId),
    };
  }
}
