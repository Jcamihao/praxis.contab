import type { TenantPrismaService } from '../../../prisma';
import type {
  ClienteParaCertificado,
  LeitorCliente,
} from '../../dominio/portas/leitor-cliente';

export class LeitorClientePrisma implements LeitorCliente {
  constructor(private readonly tenant: TenantPrismaService) {}

  obter(
    escritorioId: string,
    clienteId: string,
  ): Promise<ClienteParaCertificado | null> {
    return this.tenant.comEscritorio(escritorioId, (tx) =>
      tx.cliente.findFirst({
        where: { id: clienteId, escritorioId },
        select: { cnpj: true },
      }),
    );
  }
}
