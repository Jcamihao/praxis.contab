import { Module } from '@nestjs/common';
import { AuthModule } from './auth';
import { ConferenciaModule } from './conferencia';
import { EmissaoModule } from './emissao';
import { PrismaModule } from './prisma';
import { SaudeController } from './saude/saude.controller';

@Module({
  imports: [PrismaModule, AuthModule, ConferenciaModule, EmissaoModule],
  controllers: [SaudeController],
})
export class AppModule {}
