import type { PrismaClient } from '@prisma/client';
import type {
  ChaveDoCertificado,
  RepositorioRotacao,
} from '../../dominio/portas/repositorio-rotacao';

// Cliente administrativo (role com BYPASSRLS): so o comando de rotacao usa. Nunca importado por rota.
// `escritorioIds` restringe a rotacao (usado pelos testes para nao tocar em certificados de outros testes).
export class RepositorioRotacaoPrisma implements RepositorioRotacao {
  constructor(
    private readonly admin: PrismaClient,
    private readonly escritorioIds?: string[],
  ) {}

  async listarChaves(): Promise<ChaveDoCertificado[]> {
    const linhas = await this.admin.emissaoCertificado.findMany({
      where: this.escritorioIds
        ? { escritorioId: { in: this.escritorioIds } }
        : undefined,
      select: { id: true, idChave: true, dekCifrada: true },
    });
    return linhas.map((l) => ({
      id: l.id,
      idChave: l.idChave,
      dekCifrada: Buffer.from(l.dekCifrada),
    }));
  }

  async trocarChave(
    id: string,
    esperada: { idChave: string; dekCifrada: Buffer },
    nova: { idChave: string; dekCifrada: Buffer },
  ): Promise<boolean> {
    const resultado = await this.admin.emissaoCertificado.updateMany({
      where: {
        id,
        idChave: esperada.idChave,
        dekCifrada: Uint8Array.from(esperada.dekCifrada),
      },
      data: {
        idChave: nova.idChave,
        dekCifrada: Uint8Array.from(nova.dekCifrada),
      },
    });
    return resultado.count === 1;
  }
}
