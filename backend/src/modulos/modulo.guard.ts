import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErroApi } from '../comum';
import { ModulosService } from './modulos.service';

export const MODULO_REQUERIDO = 'moduloRequerido';

// Roda depois dos guards globais (CSRF e JWT), entao req.user ja existe.
// Sem metadado de modulo = falha fechada.
@Injectable()
export class ModuloGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly modulos: ModulosService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const modulo = this.reflector.getAllAndOverride<string | undefined>(
      MODULO_REQUERIDO,
      [ctx.getHandler(), ctx.getClass()],
    );
    const usuario = ctx
      .switchToHttp()
      .getRequest<{ user?: { escritorioId: string } }>().user;
    if (!modulo) throw new ForbiddenException();
    if (!usuario) {
      throw new ErroApi(401, 'NAO_AUTENTICADO', 'Sessão ausente ou expirada.');
    }
    if (!(await this.modulos.estaAtivo(usuario.escritorioId, modulo))) {
      throw new ErroApi(
        403,
        'MODULO_NAO_CONTRATADO',
        'Módulo não contratado para este escritório.',
      );
    }
    return true;
  }
}
