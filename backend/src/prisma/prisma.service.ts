import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

// Conecta como praxis_app (DATABASE_URL): sem superuser e sem BYPASSRLS, sujeito a RLS.
// Nunca usar este cliente para acessar dado de escritorio sem passar por TenantPrismaService.
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
