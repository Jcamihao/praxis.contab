import { Module } from '@nestjs/common';
import { AuthModule } from './auth';
import { ConferenciaModule } from './conferencia';
import { PrismaModule } from './prisma';
import { SaudeController } from './saude/saude.controller';

@Module({
  imports: [PrismaModule, AuthModule, ConferenciaModule],
  controllers: [SaudeController],
})
export class AppModule {}
