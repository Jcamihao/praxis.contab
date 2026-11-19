import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { ACESSO_SEGUNDOS, CONFIG_AUTH, lerConfigAuth } from './auth.config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { CsrfGuard } from './csrf.guard';
import { ModulosModule } from '../modulos';
import { JwtAuthGuard } from './jwt-auth.guard';

@Module({
  imports: [
    ModulosModule,
    // Segredo lido e validado no momento de criar o modulo (nao no import do arquivo).
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: lerConfigAuth().jwtSecret,
        signOptions: { algorithm: 'HS256', expiresIn: ACESSO_SEGUNDOS },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'login', ttl: 60_000, limit: 5 }],
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    { provide: CONFIG_AUTH, useFactory: lerConfigAuth },
    // Ordem dos guards globais = ordem da lista: CSRF (403, sem banco) antes do JWT (401).
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
export class AuthModule {}
