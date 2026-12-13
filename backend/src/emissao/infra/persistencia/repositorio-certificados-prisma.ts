import type { TenantPrismaService } from '../../../prisma';
import type { CertificadoCifrado } from '../../dominio/certificado';
import type { RepositorioCertificados } from '../../dominio/portas/repositorio-certificados';

// Tudo roda em comEscritorio: a RLS garante que o escritorio so enxerga a propria linha.
export class RepositorioCertificadosPrisma implements RepositorioCertificados {
  constructor(private readonly tenant: TenantPrismaService) {}

  async salvar(
    escritorioId: string,
    clienteId: string,
    certificado: CertificadoCifrado,
  ): Promise<void> {
    const colunas = colunasDe(certificado);
    await this.tenant.comEscritorio(escritorioId, (tx) =>
      tx.emissaoCertificado.upsert({
        where: { escritorioId_clienteId: { escritorioId, clienteId } },
        create: { escritorioId, clienteId, ...colunas },
        update: colunas,
      }),
    );
  }

  async obter(
    escritorioId: string,
    clienteId: string,
  ): Promise<CertificadoCifrado | null> {
    const linha = await this.tenant.comEscritorio(escritorioId, (tx) =>
      tx.emissaoCertificado.findFirst({ where: { escritorioId, clienteId } }),
    );
    if (linha === null) return null;
    return {
      metadados: {
        cnpj: linha.cnpj,
        titular: linha.titular,
        validoDe: linha.validoDe,
        validoAte: linha.validoAte,
        impressaoDigital: linha.impressaoDigital,
      },
      envelope: {
        idChave: linha.idChave,
        dekCifrada: Buffer.from(linha.dekCifrada),
        iv: Buffer.from(linha.iv),
        tag: Buffer.from(linha.tag),
        dados: Buffer.from(linha.segredoCifrado),
      },
    };
  }
}

function colunasDe(certificado: CertificadoCifrado) {
  const { metadados: m, envelope: e } = certificado;
  return {
    cnpj: m.cnpj,
    titular: m.titular,
    validoDe: m.validoDe,
    validoAte: m.validoAte,
    impressaoDigital: m.impressaoDigital,
    idChave: e.idChave,
    dekCifrada: bytes(e.dekCifrada),
    iv: bytes(e.iv),
    tag: bytes(e.tag),
    segredoCifrado: bytes(e.dados),
  };
}

// Prisma tipa bytea como Uint8Array<ArrayBuffer>: copia so o cifrado (nunca segredo em claro).
function bytes(valor: Buffer): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(valor);
}
