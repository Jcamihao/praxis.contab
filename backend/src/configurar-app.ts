import type { INestApplication } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { ErroApi, FiltroErros } from './comum';

// Mesma configuracao para main.ts e para os testes de integracao (sem divergencia).
export function configurarApp(app: INestApplication): void {
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: () => new ErroApi(400, 'VALIDACAO', 'Dados inválidos.'),
    }),
  );
  app.useGlobalFilters(new FiltroErros());
}
