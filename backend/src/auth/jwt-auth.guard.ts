import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { createParamDecorator } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { ErroApi } from '../comum';
import { COOKIE_ACESSO } from './cookies';

const PUBLICO = 'publico';
// Rota sem sessao (login e /saude). Todas as outras exigem JWT valido.
export const Publico = () => SetMetadata(PUBLICO, true);

export interface UsuarioAutenticado {
  id: string;
  escritorioId: string;
}

// Usuario da sessao, preenchido pelo JwtAuthGuard.
export const UsuarioAtual = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): UsuarioAutenticado | undefined =>
    ctx.switchToHttp().getRequest<{ user?: UsuarioAutenticado }>().user,
);

type Req = {
  cookies?: Record<string, unknown>;
  user?: UsuarioAutenticado;
};

const naoAutenticado = () =>
  new ErroApi(401, 'NAO_AUTENTICADO', 'Sessão ausente ou expirada.');

// Guard GLOBAL. Verifica so a assinatura e o prazo do JWT (HS256, fixado no JwtModule): sem banco.
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const publico = this.reflector.getAllAndOverride<boolean>(PUBLICO, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (publico) return true;

    const req = ctx.switchToHttp().getRequest<Req>();
    const token = req.cookies?.[COOKIE_ACESSO];
    if (typeof token !== 'string' || token === '') throw naoAutenticado();

    const payload = await this.jwt
      .verifyAsync<{
        sub?: unknown;
        escritorioId?: unknown;
        exp?: unknown;
      }>(token)
      .catch(() => null);
    if (
      !payload ||
      // Defesa em profundidade: o login sempre poe exp; token sem prazo nunca vale.
      typeof payload.exp !== 'number' ||
      typeof payload.sub !== 'string' ||
      typeof payload.escritorioId !== 'string' ||
      !isUUID(payload.sub) ||
      !isUUID(payload.escritorioId)
    ) {
      throw naoAutenticado();
    }
    req.user = { id: payload.sub, escritorioId: payload.escritorioId };
    return true;
  }
}
