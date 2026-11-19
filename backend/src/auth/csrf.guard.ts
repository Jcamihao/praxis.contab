import { timingSafeEqual } from 'crypto';
import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ErroApi } from '../comum';
import { CONFIG_AUTH, type ConfigAuth } from './auth.config';
import { COOKIE_CSRF } from './cookies';

const ORIGEM_APENAS = 'origemApenas';
// So para o login: ainda nao ha cookie de CSRF, so a checagem de Origin.
export const OrigemApenas = () => SetMetadata(ORIGEM_APENAS, true);

const SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Corpo FIXO: nunca diz qual checagem falhou.
const recusa = () =>
  new ErroApi(
    403,
    'CSRF_INVALIDO',
    'Requisição recusada: origem ou token de segurança inválido.',
  );

// Guard GLOBAL, antes do JwtAuthGuard: POST/PUT/PATCH/DELETE exigem Origin (ou Referer) igual a
// CORS_ORIGIN e X-CSRF-Token igual ao cookie praxis_csrf. Nada disso toca o banco.
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(CONFIG_AUTH) private readonly config: ConfigAuth,
  ) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<Request>();
    if (SEGUROS.has(req.method.toUpperCase())) return true;

    this.exigirOrigem(req);
    const apenasOrigem = this.reflector.getAllAndOverride<boolean>(
      ORIGEM_APENAS,
      [ctx.getHandler(), ctx.getClass()],
    );
    if (apenasOrigem) return true;

    const cookie: unknown = req.cookies?.[COOKIE_CSRF];
    const cabecalho: unknown = req.headers['x-csrf-token'];
    if (
      typeof cookie !== 'string' ||
      typeof cabecalho !== 'string' ||
      cookie === '' ||
      cookie.length !== cabecalho.length ||
      !timingSafeEqual(Buffer.from(cookie), Buffer.from(cabecalho))
    ) {
      throw recusa();
    }
    return true;
  }

  // Origin quando vem; sem ele, a origem do Referer. Nenhum dos dois = recusa.
  private exigirOrigem(req: Request): void {
    let origem =
      typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (origem === undefined && typeof req.headers.referer === 'string') {
      try {
        origem = new URL(req.headers.referer).origin;
      } catch {
        origem = undefined;
      }
    }
    if (origem !== this.config.origem) throw recusa();
  }
}
