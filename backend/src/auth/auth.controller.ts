import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { AuthService } from './auth.service';
import {
  COOKIE_ACESSO,
  COOKIE_CSRF,
  opcoesAcesso,
  opcoesCsrf,
} from './cookies';
import { CONFIG_AUTH, type ConfigAuth } from './auth.config';
import { LimiteLoginGuard } from './limite-login.guard';
import { LoginDto } from './login.dto';
import { OrigemApenas } from './csrf.guard';
import {
  Publico,
  UsuarioAtual,
  type UsuarioAutenticado,
} from './jwt-auth.guard';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(CONFIG_AUTH) private readonly config: ConfigAuth,
  ) {}

  @Publico()
  @OrigemApenas()
  @UseGuards(LimiteLoginGuard)
  @Post('login')
  @HttpCode(204)
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const { acesso, csrf } = await this.auth.login(dto.email, dto.senha);
    res.setHeader('Cache-Control', 'no-store');
    res.cookie(COOKIE_ACESSO, acesso, opcoesAcesso(this.config.cookieSecure));
    res.cookie(COOKIE_CSRF, csrf, opcoesCsrf(this.config.cookieSecure));
  }

  @Post('logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response): void {
    // Limpa com os mesmos atributos de caminho e Secure que criaram os cookies.
    res.clearCookie(COOKIE_ACESSO, opcoesAcesso(this.config.cookieSecure));
    res.clearCookie(COOKIE_CSRF, opcoesCsrf(this.config.cookieSecure));
  }

  @Get('me')
  me(@UsuarioAtual() usuario: UsuarioAutenticado | undefined) {
    return this.auth.perfil(usuario!);
  }
}
