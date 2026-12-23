import {
  corpoCancelamento,
  exigirJustificativa,
  motivoCancelamentoDe,
  type CancelamentoRegistrado,
} from '../dominio/cancelamento';
import { exigirChaveIdempotencia } from './solicitar-emissao';
import {
  IdempotencyKeyReutilizada,
  PedidoNaoCancelavel,
  PedidoNaoEncontrado,
} from '../dominio/erros';
import type { EstadoPedido } from '../dominio/estado-pedido';
import type { Pedido } from '../dominio/pedido';
import type { CalculadorHash } from '../dominio/portas/calculador-hash';
import type { RepositorioPedidos } from '../dominio/portas/repositorio-pedidos';
import type { Relogio } from '../dominio/portas/relogio';

export type EntradaSolicitarCancelamento = {
  escritorioId: string;
  pedidoId: string;
  chaveIdempotencia: string;
  motivoCodigo: string;
  justificativa: string;
};

export type ResultadoSolicitarCancelamento = { estado: EstadoPedido };

// Prazo e por municipio e o valor ainda nao foi verificado (pesquisa-sefin 5): null = nao
// checar aqui e deixar a Sefin decidir (regra E0822). Nunca fixar constante no codigo.
export type ConfigSolicitarCancelamento = { prazoDias: number | null };

const DIA_MS = 24 * 60 * 60 * 1000;

// Registra o pedido de cancelamento (AUTORIZADA -> CANCELANDO). O envio do evento e do worker.
export class SolicitarCancelamento {
  constructor(
    private readonly pedidos: RepositorioPedidos,
    private readonly hash: CalculadorHash,
    private readonly relogio: Relogio,
    private readonly config: ConfigSolicitarCancelamento,
  ) {}

  async executar(
    entrada: EntradaSolicitarCancelamento,
  ): Promise<ResultadoSolicitarCancelamento> {
    exigirChaveIdempotencia(entrada.chaveIdempotencia);
    const motivoCodigo = motivoCancelamentoDe(entrada.motivoCodigo);
    const justificativa = exigirJustificativa(entrada.justificativa);
    const pedido = await this.pedidos.obter(
      entrada.escritorioId,
      entrada.pedidoId,
    );
    if (pedido === null) throw new PedidoNaoEncontrado();

    const registrado: CancelamentoRegistrado = {
      chaveIdempotencia: entrada.chaveIdempotencia,
      hashCorpo: this.hash.sha256(
        `${pedido.id}\n${corpoCancelamento({ motivoCodigo, justificativa })}`,
      ),
      motivoCodigo,
      justificativa,
    };

    // Chave repetida para o mesmo conteudo devolve o estado atual sem nova transicao.
    if (pedido.cancelamento?.chaveIdempotencia === entrada.chaveIdempotencia) {
      if (pedido.cancelamento.hashCorpo !== registrado.hashCorpo)
        throw new IdempotencyKeyReutilizada();
      return { estado: pedido.estado };
    }

    // Chave nova (ou primeiro pedido): outra intencao do escritorio. Exige nota autorizada.
    this.exigirCancelavel(pedido);
    const transitou = await this.pedidos.transitar(
      entrada.escritorioId,
      pedido.id,
      'AUTORIZADA',
      'CANCELANDO',
      { cancelamento: registrado, proximaTentativaEm: null, motivos: [] },
    );
    if (transitou) return { estado: 'CANCELANDO' };

    const atual = await this.pedidos.obter(entrada.escritorioId, pedido.id);
    if (atual === null) throw new PedidoNaoEncontrado();
    if (atual.cancelamento?.chaveIdempotencia === entrada.chaveIdempotencia) {
      if (atual.cancelamento.hashCorpo !== registrado.hashCorpo)
        throw new IdempotencyKeyReutilizada();
      return { estado: atual.estado };
    }
    this.exigirCancelavel(atual);
    throw new PedidoNaoCancelavel('o pedido mudou de estado, tente novamente');
  }

  private exigirCancelavel(pedido: Pedido): void {
    if (pedido.estado === 'CANCELADA')
      throw new PedidoNaoCancelavel('a nota ja foi cancelada');
    if (pedido.estado !== 'AUTORIZADA')
      throw new PedidoNaoCancelavel('a nota ainda não foi autorizada');
    if (pedido.chaveAcesso === null)
      throw new PedidoNaoCancelavel('a nota nao tem chave de acesso');
    const { prazoDias } = this.config;
    if (
      prazoDias !== null &&
      this.relogio.agora().getTime() - pedido.criadoEm.getTime() >
        prazoDias * DIA_MS
    ) {
      throw new PedidoNaoCancelavel(
        `a nota esta fora do prazo de cancelamento de ${prazoDias} dias`,
      );
    }
  }
}
