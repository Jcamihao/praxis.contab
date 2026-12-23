import { Prisma } from '@prisma/client';
import type { TenantPrismaService } from '../../../prisma';
import {
  exigirTransicao,
  type EstadoPedido,
} from '../../dominio/estado-pedido';
import { NumeroDps } from '../../dominio/valores/numero-dps';
import type { Pedido, PatchPedido, ResumoPedido } from '../../dominio/pedido';
import type {
  FiltroListagemPedidos,
  NovoPedido,
  PaginaPedidos,
  ReivindicacaoPedido,
  RepositorioPedidos,
  ResultadoCriacao,
} from '../../dominio/portas/repositorio-pedidos';
import { LeituraPedidosPrisma } from './leitura-pedidos-prisma';
import { ReivindicadorPedidosPrisma } from './reivindicador-pedidos-prisma';
import {
  dadosParaJson,
  paraPedido,
  cancelamentoParaJson,
} from './mapeamento-pedido';

type Transacao = Prisma.TransactionClient;

// Escritas de pedido: uma transacao curta por metodo, sem I/O de rede. Tudo passa por comEscritorio.
export class RepositorioPedidosPrisma implements RepositorioPedidos {
  private readonly reivindicador: ReivindicadorPedidosPrisma;
  private readonly leitura: LeituraPedidosPrisma;

  constructor(
    private readonly tenant: TenantPrismaService,
    leaseMs: number,
  ) {
    this.reivindicador = new ReivindicadorPedidosPrisma(tenant, leaseMs);
    this.leitura = new LeituraPedidosPrisma(tenant);
  }

  obterResumo(
    escritorioId: string,
    pedidoId: string,
  ): Promise<ResumoPedido | null> {
    return this.leitura.obterResumo(escritorioId, pedidoId);
  }

  listar(
    escritorioId: string,
    filtro: FiltroListagemPedidos,
  ): Promise<PaginaPedidos> {
    return this.leitura.listar(escritorioId, filtro);
  }

  // Numero so se consome com commit. Corrida na chave: a transacao inteira desfaz (o numero volta) e le o vencedor.
  async criarComNumero(novo: NovoPedido): Promise<ResultadoCriacao> {
    try {
      return await this.tenant.comEscritorio(novo.escritorioId, (tx) =>
        this.criarNaTransacao(tx, novo),
      );
    } catch (erro) {
      if (!ehChaveDuplicada(erro)) throw erro;
      const vencedor = await this.obterPorChave(
        novo.escritorioId,
        novo.chaveIdempotencia,
      );
      if (vencedor === null) throw erro;
      return { pedido: vencedor, criado: false };
    }
  }

  obter(escritorioId: string, pedidoId: string): Promise<Pedido | null> {
    return this.tenant.comEscritorio(escritorioId, async (tx) => {
      const linha = await tx.emissaoPedido.findFirst({
        where: { id: pedidoId, escritorioId },
      });
      return linha === null ? null : paraPedido(linha);
    });
  }

  obterPorChave(
    escritorioId: string,
    chaveIdempotencia: string,
  ): Promise<Pedido | null> {
    return this.tenant.comEscritorio(escritorioId, (tx) =>
      this.buscarPorChaveNaTransacao(tx, escritorioId, chaveIdempotencia),
    );
  }

  // A transicao so vale se o estado ainda for "de". Documento XML nasce na mesma transacao.
  async transitar(
    escritorioId: string,
    pedidoId: string,
    de: EstadoPedido,
    para: EstadoPedido,
    patch: PatchPedido = {},
  ): Promise<boolean> {
    exigirTransicao(de, para);
    return this.tenant.comEscritorio(escritorioId, async (tx) => {
      const alteradas = await this.atualizarSeEstado(tx, {
        escritorioId,
        pedidoId,
        estado: de,
        dados: { ...dadosDoPatch(patch), estado: para },
      });
      if (!alteradas) return false;
      if (patch.xmlAutorizado !== undefined) {
        await gravarDocumento(
          tx,
          escritorioId,
          pedidoId,
          'XML',
          patch.xmlAutorizado,
        );
      }
      if (patch.xmlEvento !== undefined) {
        await gravarDocumento(
          tx,
          escritorioId,
          pedidoId,
          'EVENTO_CANCELAMENTO',
          patch.xmlEvento,
        );
      }
      return true;
    });
  }

  reagendar(
    escritorioId: string,
    pedidoId: string,
    estado: EstadoPedido,
    patch: PatchPedido,
  ): Promise<boolean> {
    return this.tenant.comEscritorio(escritorioId, (tx) =>
      this.atualizarSeEstado(tx, {
        escritorioId,
        pedidoId,
        estado,
        dados: dadosDoPatch(patch),
      }),
    );
  }

  reivindicarProximo(agora: Date): Promise<ReivindicacaoPedido | null> {
    return this.reivindicador.reivindicarProximo(agora);
  }

  // Protegido: o spec sobrescreve para forcar a corrida de unicidade.
  protected async buscarPorChaveNaTransacao(
    tx: Transacao,
    escritorioId: string,
    chaveIdempotencia: string,
  ): Promise<Pedido | null> {
    const linha = await tx.emissaoPedido.findFirst({
      where: { escritorioId, chaveIdempotencia },
    });
    return linha === null ? null : paraPedido(linha);
  }

  private async criarNaTransacao(
    tx: Transacao,
    novo: NovoPedido,
  ): Promise<ResultadoCriacao> {
    const existente = await this.buscarPorChaveNaTransacao(
      tx,
      novo.escritorioId,
      novo.chaveIdempotencia,
    );
    if (existente !== null) return { pedido: existente, criado: false };

    const numeroDps = await reservarProximoNumero(tx, novo);
    const linha = await tx.emissaoPedido.create({
      data: {
        escritorioId: novo.escritorioId,
        clienteId: novo.clienteId,
        chaveIdempotencia: novo.chaveIdempotencia,
        hashCorpo: novo.hashCorpo,
        estado: 'PENDENTE',
        serie: novo.serie,
        numeroDps,
        dados: dadosParaJson(novo.dados),
      },
    });
    return { pedido: paraPedido(linha), criado: true };
  }

  private async atualizarSeEstado(
    tx: Transacao,
    alvo: {
      escritorioId: string;
      pedidoId: string;
      estado: EstadoPedido;
      dados: Prisma.EmissaoPedidoUncheckedUpdateManyInput;
    },
  ): Promise<boolean> {
    const { count } = await tx.emissaoPedido.updateMany({
      where: {
        id: alvo.pedidoId,
        escritorioId: alvo.escritorioId,
        estado: alvo.estado,
      },
      data: alvo.dados,
    });
    return count === 1;
  }
}

// Garante a linha da sequencia, trava com FOR NO KEY UPDATE (serializa escritores sem bloquear filhos) e incrementa.
async function reservarProximoNumero(
  tx: Transacao,
  novo: NovoPedido,
): Promise<bigint> {
  const chave = {
    escritorioId: novo.escritorioId,
    clienteId: novo.clienteId,
    serie: novo.serie,
  };
  await tx.$executeRaw`
    INSERT INTO "EmissaoSequencia" ("escritorioId", "clienteId", "serie", "ultimoNumero")
    VALUES (${chave.escritorioId}, ${chave.clienteId}, ${chave.serie}, 0)
    ON CONFLICT DO NOTHING`;
  const [linha] = await tx.$queryRaw<{ ultimoNumero: bigint }[]>`
    SELECT "ultimoNumero" FROM "EmissaoSequencia"
    WHERE "escritorioId" = ${chave.escritorioId}
      AND "clienteId" = ${chave.clienteId}
      AND "serie" = ${chave.serie}
    FOR NO KEY UPDATE`;
  const proximo = NumeroDps.de(Number(linha.ultimoNumero) + 1).valor;
  await tx.emissaoSequencia.update({
    where: { escritorioId_clienteId_serie: chave },
    data: { ultimoNumero: BigInt(proximo) },
  });
  return BigInt(proximo);
}

async function gravarDocumento(
  tx: Transacao,
  escritorioId: string,
  pedidoId: string,
  tipo: string,
  xml: string,
): Promise<void> {
  await tx.emissaoDocumento.create({
    data: {
      escritorioId,
      pedidoId,
      tipo,
      conteudo: new Uint8Array(Buffer.from(xml, 'utf8')),
    },
  });
}

function dadosDoPatch(
  patch: PatchPedido,
): Prisma.EmissaoPedidoUncheckedUpdateManyInput {
  // Todo passo do processamento devolve o pedido: libera o lease para o proximo passo nao esperar a expiracao.
  return {
    reivindicadoAte: null,
    tentativas: patch.tentativas,
    tentativasLocais: patch.tentativasLocais,
    proximaTentativaEm: patch.proximaTentativaEm,
    bloqueadoAte: patch.bloqueadoAte,
    chaveAcesso: patch.chaveAcesso,
    motivos: patch.motivos === undefined ? undefined : { set: patch.motivos },
    cancelamento:
      patch.cancelamento === undefined
        ? undefined
        : patch.cancelamento === null
          ? Prisma.DbNull
          : cancelamentoParaJson(patch.cancelamento),
  };
}

function ehChaveDuplicada(erro: unknown): boolean {
  return (
    erro instanceof Prisma.PrismaClientKnownRequestError &&
    erro.code === 'P2002'
  );
}
