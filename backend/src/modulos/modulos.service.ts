import { Injectable } from '@nestjs/common';
import { TenantPrismaService } from '../prisma';

// Dono da tabela ModuloContratado. Os outros modulos consultam por aqui, nunca pela tabela.
@Injectable()
export class ModulosService {
  constructor(private readonly tenant: TenantPrismaService) {}

  // Nomes dos modulos ativos do escritorio, em ordem alfabetica.
  listarAtivos(escritorioId: string): Promise<string[]> {
    return this.tenant.comEscritorio(escritorioId, async (tx) =>
      (
        await tx.moduloContratado.findMany({
          where: { escritorioId, ativo: true },
          select: { modulo: true },
          orderBy: { modulo: 'asc' },
        })
      ).map((m) => m.modulo),
    );
  }

  // Verdadeiro so com linha ativa. Linha ausente ou ativo = false: falso.
  async estaAtivo(escritorioId: string, modulo: string): Promise<boolean> {
    const linha = await this.tenant.comEscritorio(escritorioId, (tx) =>
      tx.moduloContratado.findFirst({
        where: { escritorioId, modulo, ativo: true },
        select: { id: true },
      }),
    );
    return linha !== null;
  }
}
