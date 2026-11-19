import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configurarApp } from './configurar-app';
import { validarEnv } from './env';

async function bootstrap(): Promise<void> {
  const env = validarEnv();
  const app = await NestFactory.create(AppModule);
  configurarApp(app);
  await app.listen(env.PORT, '127.0.0.1');
}

bootstrap().catch((erro: unknown) => {
  const mensagem =
    erro instanceof Error ? erro.message : 'erro desconhecido na subida';
  process.stderr.write(`${mensagem}\n`);
  process.exit(1);
});
