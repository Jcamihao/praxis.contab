import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ErroApi } from '../comum';
import { TenantPrismaService } from '../prisma';
import { toCsv } from './csv';

// Avisos de classificação: informam o contador, não mudam o estado do item.
const MENSAGEM_AVISO: Record<string, string> = {
  CLASSIFICACAO_INEXISTENTE: 'cClassTrib não existe na data do fato gerador',
  NBS_INCOMPATIVEL: 'NBS incompatível com o cClassTrib na data do fato gerador',
  NCM_INCOMPATIVEL: 'NCM incompatível com o cClassTrib na data do fato gerador',
};

@Injectable()
export class ConsultaService {
  constructor(private readonly tenant: TenantPrismaService) {}
  private async buscar(escritorioId: string, id?: string) {
    return this.tenant.comEscritorio(escritorioId, (tx) =>
      tx.conferencia.findMany({
        where: { escritorioId, ...(id ? { id } : {}) },
        orderBy: { criadaEm: 'desc' },
        include: {
          documentos: {
            orderBy: { criadoEm: 'asc' },
            include: { itens: { orderBy: { numero: 'asc' } } },
          },
        },
      }),
    );
  }
  private totais(documentos: { itens: { estado: string }[] }[]) {
    const totais = { ok: 0, divergente: 0, simulado: 0, erro: 0 };
    for (const doc of documentos)
      for (const item of doc.itens) {
        if (item.estado in totais) totais[item.estado as keyof typeof totais]++;
      }
    return totais;
  }
  async listar(escritorioId: string) {
    return (await this.buscar(escritorioId)).map((c) => ({
      id: c.id,
      criadaEm: c.criadaEm,
      status: c.status,
      totais: this.totais(c.documentos),
    }));
  }
  private async detalheBruto(escritorioId: string, id: string) {
    const [c] = await this.buscar(escritorioId, id);
    if (!c)
      throw new ErroApi(404, 'NAO_ENCONTRADO', 'Conferência não encontrada.');
    return c;
  }
  async detalhe(escritorioId: string, id: string) {
    const c = await this.detalheBruto(escritorioId, id);
    const valor = (v: Prisma.Decimal | null) => v?.toFixed(2) ?? null;
    const soma = (a: Prisma.Decimal | null, b: Prisma.Decimal | null) =>
      a && b ? a.plus(b).toFixed(2) : null;
    return {
      id: c.id,
      criadaEm: c.criadaEm,
      status: c.status,
      aviso: 'cálculo simulado, apoio ao contador',
      totais: this.totais(c.documentos),
      documentos: c.documentos.map((d) => ({
        id: d.id,
        nomeArquivo: d.nomeArquivo,
        tipo: d.tipo,
        estado: d.status,
        motivo: d.motivo,
        pendencia: d.pendencia,
        itens: d.itens.map((i) => ({
          id: i.id,
          numero: i.numero,
          estado: i.estado,
          valorInformado: soma(i.vCbsNota, i.vIbsNota),
          valorCalculado: soma(i.vCbsCalculado, i.vIbsCalculado),
          avisos: i.avisos.map((codigo) => ({
            codigo,
            mensagem: MENSAGEM_AVISO[codigo],
          })),
          vCbsNota: valor(i.vCbsNota),
          vIbsNota: valor(i.vIbsNota),
          vCbsCalculado: valor(i.vCbsCalculado),
          vIbsCalculado: valor(i.vIbsCalculado),
          memoriaCalculo: i.memoriaCalculo,
          mensagem: i.erroCodigo,
        })),
      })),
    };
  }
  async csv(escritorioId: string, id: string) {
    const c = await this.detalheBruto(escritorioId, id);
    return toCsv(
      c.documentos.flatMap((d) =>
        d.itens.map((i) => ({
          documento: d.nomeArquivo,
          item: i.numero,
          ncmNbs: i.ncm ?? i.nbs ?? '',
          cst: i.cst,
          cClassTrib: i.cClassTrib,
          base: i.baseCalculo.toFixed(2),
          vCbsNota: i.vCbsNota?.toFixed(2),
          vCbsCalculado: i.vCbsCalculado?.toFixed(2),
          vIbsNota: i.vIbsNota?.toFixed(2),
          vIbsCalculado: i.vIbsCalculado?.toFixed(2),
          estado: i.estado,
          erro: i.erroCodigo,
        })),
      ),
    );
  }
}
