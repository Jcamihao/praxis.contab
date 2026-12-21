import { PedidoNaoEncontrado } from '../dominio/erros';
import type { ResumoPedido } from '../dominio/pedido';
import type {
  FiltroListagemPedidos,
  PaginaPedidos,
  RepositorioPedidos,
} from '../dominio/portas/repositorio-pedidos';

// Pedido de outro escritorio e inexistente viram o mesmo erro: nao vaza existencia.
export class ConsultarEmissao {
  constructor(private readonly pedidos: RepositorioPedidos) {}

  async obter(escritorioId: string, pedidoId: string): Promise<ResumoPedido> {
    const pedido = await this.pedidos.obterResumo(escritorioId, pedidoId);
    if (pedido === null) throw new PedidoNaoEncontrado();
    return pedido;
  }

  listar(
    escritorioId: string,
    filtro: FiltroListagemPedidos,
  ): Promise<PaginaPedidos> {
    return this.pedidos.listar(escritorioId, filtro);
  }
}
