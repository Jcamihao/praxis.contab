import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ErroApi } from '../comum';
import { TenantPrismaService } from '../prisma';
import { cnpjValido, CriarClienteDto } from './clientes.dto';

// Leitura publica do cliente para outros modulos: so os campos de que precisam.
export type ClienteResumo = {
  id: string;
  cnpj: string;
  municipio: number;
  crt: number;
};

@Injectable()
export class ClientesService {
  constructor(private readonly tenant: TenantPrismaService) {}

  async listar(escritorioId: string) {
    const clientes = await this.tenant.comEscritorio(escritorioId, (tx) =>
      tx.cliente.findMany({
        where: { escritorioId },
        orderBy: { razaoSocial: 'asc' },
      }),
    );
    return clientes.map((cliente) => this.formatar(cliente));
  }

  obter(
    escritorioId: string,
    clienteId: string,
  ): Promise<ClienteResumo | null> {
    return this.tenant.comEscritorio(escritorioId, (tx) =>
      tx.cliente.findFirst({
        where: { id: clienteId, escritorioId },
        select: { id: true, cnpj: true, municipio: true, crt: true },
      }),
    );
  }

  async criar(escritorioId: string, dto: CriarClienteDto) {
    if (
      !cnpjValido(dto.cnpj) ||
      !dto.nome.trim() ||
      Math.trunc(dto.municipio / 100000) !== dto.codigoUf
    ) {
      throw new ErroApi(400, 'VALIDACAO', 'Dados inválidos.');
    }
    try {
      const cliente = await this.tenant.comEscritorio(escritorioId, (tx) =>
        tx.cliente.create({
          data: {
            escritorioId,
            cnpj: dto.cnpj,
            razaoSocial: dto.nome.trim(),
            crt: dto.crt,
            uf: dto.uf,
            codigoUf: dto.codigoUf,
            municipio: dto.municipio,
            cAtivSN: dto.cAtivSN,
            pIBSSN: dto.pIBSSN,
            pCBSSN: dto.pCBSSN,
          },
        }),
      );
      return this.formatar(cliente);
    } catch (erro) {
      if (
        erro instanceof Prisma.PrismaClientKnownRequestError &&
        erro.code === 'P2002'
      )
        throw new ErroApi(400, 'VALIDACAO', 'Cliente já cadastrado.');
      throw erro;
    }
  }

  private formatar(cliente: {
    id: string;
    cnpj: string;
    razaoSocial: string;
    crt: number;
    uf: string;
    codigoUf: number;
    municipio: number;
    cAtivSN: string | null;
    pIBSSN: Prisma.Decimal | null;
    pCBSSN: Prisma.Decimal | null;
  }) {
    return {
      id: cliente.id,
      cnpj: cliente.cnpj,
      nome: cliente.razaoSocial,
      crt: cliente.crt,
      uf: cliente.uf,
      codigoUf: cliente.codigoUf,
      municipio: cliente.municipio,
      cAtivSN: cliente.cAtivSN,
      pIBSSN: cliente.pIBSSN?.toFixed(4) ?? null,
      pCBSSN: cliente.pCBSSN?.toFixed(4) ?? null,
    };
  }
}
