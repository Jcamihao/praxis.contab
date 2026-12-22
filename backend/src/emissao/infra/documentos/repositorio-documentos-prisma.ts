import type { TenantPrismaService } from '../../../prisma';
import type {
  RepositorioDocumentos,
  TipoDocumento,
} from '../../dominio/portas/repositorio-documentos';

// Escrita e leitura sempre por comEscritorio: RLS decide o que existe.
// Append-only (regra do schema: documento fiscal nao se apaga): gravar de novo
// cria a nova versao e obter devolve a mais recente; as antigas ficam como historia.
export class RepositorioDocumentosPrisma implements RepositorioDocumentos {
  constructor(private readonly tenant: TenantPrismaService) {}

  async salvar(
    escritorioId: string,
    pedidoId: string,
    tipo: TipoDocumento,
    conteudo: Buffer,
  ): Promise<void> {
    await this.tenant.comEscritorio(escritorioId, (tx) =>
      tx.emissaoDocumento.create({
        data: {
          escritorioId,
          pedidoId,
          tipo,
          conteudo: new Uint8Array(conteudo),
        },
      }),
    );
  }

  async obter(
    escritorioId: string,
    pedidoId: string,
    tipo: TipoDocumento,
  ): Promise<Buffer | null> {
    const documento = await this.tenant.comEscritorio(escritorioId, (tx) =>
      tx.emissaoDocumento.findFirst({
        where: { pedidoId, tipo },
        orderBy: { criadoEm: 'desc' },
      }),
    );
    return documento === null ? null : Buffer.from(documento.conteudo);
  }
}
