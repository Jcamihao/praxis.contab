import type { EmissaoPedido } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { DadosPedidoCorrompidos } from '../../dominio/erros';
import type { CancelamentoRegistrado } from '../../dominio/cancelamento';
import { heMotivoCancelamento } from '../../dominio/cancelamento';
import type { DadosNota, Pedido } from '../../dominio/pedido';
import type { EstadoPedido } from '../../dominio/estado-pedido';

const SIMPLES = ['MEI', 'SN'];

// Pedido sai do banco com Json: a forma minima e checada antes de virar dominio.
export function paraPedido(linha: EmissaoPedido): Pedido {
  return {
    id: linha.id,
    escritorioId: linha.escritorioId,
    clienteId: linha.clienteId,
    chaveIdempotencia: linha.chaveIdempotencia,
    hashCorpo: linha.hashCorpo,
    estado: linha.estado as EstadoPedido,
    serie: linha.serie,
    numeroDps: Number(linha.numeroDps),
    dados: dadosDeJson(linha.dados),
    tentativas: linha.tentativas,
    tentativasLocais: linha.tentativasLocais,
    proximaTentativaEm: linha.proximaTentativaEm,
    bloqueadoAte: linha.bloqueadoAte,
    chaveAcesso: linha.chaveAcesso,
    motivos: linha.motivos,
    criadoEm: linha.criadoEm,
    cancelamento: cancelamentoDeJson(linha.cancelamento),
  };
}

export function dadosParaJson(dados: DadosNota): Prisma.InputJsonObject {
  return JSON.parse(JSON.stringify(dados)) as Prisma.InputJsonObject;
}

export function dadosDeJson(valor: unknown): DadosNota {
  if (!formaMinimaValida(valor)) throw new DadosPedidoCorrompidos();
  return valor as unknown as DadosNota;
}

function formaMinimaValida(valor: unknown): valor is Record<string, unknown> {
  if (!registro(valor)) return false;
  const { prestador, servico, competencia } = valor;
  return (
    typeof competencia === 'string' &&
    registro(prestador) &&
    typeof prestador.cnpj === 'string' &&
    typeof prestador.municipio === 'number' &&
    typeof prestador.simples === 'string' &&
    SIMPLES.includes(prestador.simples) &&
    registro(servico) &&
    typeof servico.codigoNacional === 'string' &&
    typeof servico.descricao === 'string' &&
    typeof servico.valor === 'string'
  );
}

function registro(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

// Cancelamento foi gravado por nos; forma errada aqui e banco corrompido ou mao intencionada.
export function cancelamentoDeJson(
  valor: unknown,
): CancelamentoRegistrado | null {
  if (valor === null || valor === undefined) return null;
  if (
    !registro(valor) ||
    typeof valor.chaveIdempotencia !== 'string' ||
    typeof valor.hashCorpo !== 'string' ||
    typeof valor.motivoCodigo !== 'string' ||
    !heMotivoCancelamento(valor.motivoCodigo) ||
    typeof valor.justificativa !== 'string'
  ) {
    throw new DadosPedidoCorrompidos();
  }
  return {
    chaveIdempotencia: valor.chaveIdempotencia,
    hashCorpo: valor.hashCorpo,
    motivoCodigo: valor.motivoCodigo,
    justificativa: valor.justificativa,
  };
}

export function cancelamentoParaJson(
  cancelamento: CancelamentoRegistrado,
): Prisma.InputJsonObject {
  return { ...cancelamento };
}
