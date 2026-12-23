import type { DadosDps } from './dps';
import type { EstadoPedido } from './estado-pedido';
import type { CancelamentoRegistrado } from './cancelamento';

export type DadosNota = Omit<
  DadosDps,
  'serie' | 'numero' | 'emitidaEm' | 'ambiente'
>;

export type Pedido = {
  id: string;
  escritorioId: string;
  clienteId: string;
  chaveIdempotencia: string;
  hashCorpo: string;
  estado: EstadoPedido;
  serie: string;
  numeroDps: number;
  dados: DadosNota;
  tentativas: number;
  tentativasLocais: number;
  proximaTentativaEm: Date | null;
  bloqueadoAte: Date | null;
  chaveAcesso: string | null;
  motivos: string[];
  criadoEm: Date;
  cancelamento: CancelamentoRegistrado | null;
};

// Resumo publico do pedido: sem dados da nota, sem XML e sem certificado.
export type ResumoPedido = {
  id: string;
  clienteId: string;
  estado: EstadoPedido;
  serie: string;
  numeroDps: number;
  chaveAcesso: string | null;
  motivos: string[];
  criadoEm: Date;
  atualizadoEm: Date;
};

export type PatchPedido = {
  tentativas?: number;
  tentativasLocais?: number;
  proximaTentativaEm?: Date | null;
  bloqueadoAte?: Date | null;
  chaveAcesso?: string;
  motivos?: string[];
  xmlAutorizado?: string;
  xmlEvento?: string;
  cancelamento?: CancelamentoRegistrado | null;
};

// Base do hash de idempotencia: mesma nota, mesmo texto, independente da ordem das chaves.
export function corpoCanonico(dados: DadosNota): string {
  return JSON.stringify(ordenarChaves(dados));
}

function ordenarChaves(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(ordenarChaves);
  if (typeof valor === 'object' && valor !== null) {
    const registro = valor as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(registro)
        .sort()
        .map((chave) => [chave, ordenarChaves(registro[chave])]),
    );
  }
  return valor;
}

const BASE_MS = 30 * 1000;
const TETO_MS = 60 * 60 * 1000;

export function backoff(tentativas: number, agora: Date): Date {
  return new Date(
    agora.getTime() + Math.min(BASE_MS * 2 ** tentativas, TETO_MS),
  );
}
