import { Module } from '@nestjs/common';
import { AuthModule } from './auth';
import { PrismaModule } from './prisma';
import { SaudeController } from './saude/saude.controller';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [SaudeController],
})
export class AppModule {}
