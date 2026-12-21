import type { EstadoPedido } from '../estado-pedido';
import type { DadosNota, Pedido, PatchPedido, ResumoPedido } from '../pedido';

export type FiltroListagemPedidos = {
  clienteId?: string;
  cursor?: string;
  limite: number;
};

export type PaginaPedidos = {
  itens: ResumoPedido[];
  proximoCursor: string | null;
};

export type NovoPedido = {
  escritorioId: string;
  clienteId: string;
  chaveIdempotencia: string;
  hashCorpo: string;
  dados: DadosNota;
  serie: string;
};

export type ResultadoCriacao = { pedido: Pedido; criado: boolean };

export type ReivindicacaoPedido = { escritorioId: string; pedidoId: string };

// Cada metodo e uma operacao atomica. transitar e reagendar so gravam se o estado ainda for o esperado.
export interface RepositorioPedidos {
  criarComNumero(novo: NovoPedido): Promise<ResultadoCriacao>;
  obter(escritorioId: string, pedidoId: string): Promise<Pedido | null>;
  obterResumo(
    escritorioId: string,
    pedidoId: string,
  ): Promise<ResumoPedido | null>;
  listar(
    escritorioId: string,
    filtro: FiltroListagemPedidos,
  ): Promise<PaginaPedidos>;
  obterPorChave(
    escritorioId: string,
    chaveIdempotencia: string,
  ): Promise<Pedido | null>;
  transitar(
    escritorioId: string,
    pedidoId: string,
    de: EstadoPedido,
    para: EstadoPedido,
    patch?: PatchPedido,
  ): Promise<boolean>;
  reagendar(
    escritorioId: string,
    pedidoId: string,
    estado: EstadoPedido,
    patch: PatchPedido,
  ): Promise<boolean>;
  reivindicarProximo(agora: Date): Promise<ReivindicacaoPedido | null>;
}
