import {
  exigirTransicao,
  type EstadoPedido,
} from '../../src/emissao/dominio/estado-pedido';
import type {
  Pedido,
  PatchPedido,
  ResumoPedido,
} from '../../src/emissao/dominio/pedido';
import type {
  FiltroListagemPedidos,
  NovoPedido,
  PaginaPedidos,
  ReivindicacaoPedido,
  RepositorioPedidos,
  ResultadoCriacao,
} from '../../src/emissao/dominio/portas/repositorio-pedidos';
import {
  decodificarCursor,
  paginar,
  type PosicaoCursor,
} from '../../src/emissao/infra/persistencia/cursor-pedidos';
import type { RegistroChamadas } from './registro-chamadas';

// Fake do repositorio de pedidos. A fila serializa as operacoes, como a transacao do banco faria.
// Pedido nao carrega o XML: o documento autorizado fica num mapa a parte.
export class RepositorioPedidosMemoria implements RepositorioPedidos {
  private readonly pedidos = new Map<string, Pedido>();
  private readonly porChave = new Map<string, string>();
  private readonly ultimoNumero = new Map<string, number>();
  private readonly xmls = new Map<string, string>();
  private readonly xmlsEvento = new Map<string, string>();
  private readonly criadosEm = new Map<string, Date>();
  private fila: Promise<unknown> = Promise.resolve();
  private sequencia = 0;
  private falhaAposReserva = false;

  constructor(
    private readonly registro?: RegistroChamadas,
    private readonly agora: () => Date = () => new Date(),
  ) {}

  criarComNumero(novo: NovoPedido): Promise<ResultadoCriacao> {
    return this.naFila(() => this.criarAtomico(novo));
  }

  obterPorChave(
    escritorioId: string,
    chaveIdempotencia: string,
  ): Promise<Pedido | null> {
    return Promise.resolve(
      this.pedidoDaChave(escritorioId, chaveIdempotencia) ?? null,
    );
  }

  obter(escritorioId: string, pedidoId: string): Promise<Pedido | null> {
    return Promise.resolve(this.doEscritorio(escritorioId, pedidoId) ?? null);
  }

  // Cursor invalido vira rejeicao (como no banco), nao excecao sincrona.
  listar(
    escritorioId: string,
    filtro: FiltroListagemPedidos,
  ): Promise<PaginaPedidos> {
    return Promise.resolve().then(() =>
      this.paginarResumos(escritorioId, filtro),
    );
  }

  obterResumo(
    escritorioId: string,
    pedidoId: string,
  ): Promise<ResumoPedido | null> {
    const pedido = this.doEscritorio(escritorioId, pedidoId);
    return Promise.resolve(pedido === undefined ? null : this.resumoDe(pedido));
  }

  transitar(
    escritorioId: string,
    pedidoId: string,
    de: EstadoPedido,
    para: EstadoPedido,
    patch: PatchPedido = {},
  ): Promise<boolean> {
    this.registro?.registrar(`transitar:${para}`);
    return this.naFila(() => {
      const atual = this.doEscritorio(escritorioId, pedidoId);
      if (atual === undefined || atual.estado !== de) return false;
      exigirTransicao(de, para);
      this.gravar({ ...aplicarPatch(atual, patch), estado: para }, patch);
      return true;
    });
  }

  reagendar(
    escritorioId: string,
    pedidoId: string,
    estado: EstadoPedido,
    patch: PatchPedido,
  ): Promise<boolean> {
    this.registro?.registrar('reagendar');
    return this.naFila(() => {
      const atual = this.doEscritorio(escritorioId, pedidoId);
      if (atual === undefined || atual.estado !== estado) return false;
      this.gravar(aplicarPatch(atual, patch), patch);
      return true;
    });
  }

  reivindicarProximo(): Promise<ReivindicacaoPedido | null> {
    return Promise.reject(
      new Error('reivindicarProximo fora do escopo da Tarefa 5a'),
    );
  }

  inserir(pedido: Pedido): void {
    this.gravar(pedido, {});
    this.criadosEm.set(pedido.id, this.agora());
    this.porChave.set(
      `${pedido.escritorioId}|${pedido.chaveIdempotencia}`,
      pedido.id,
    );
  }

  mudarEstadoDireto(pedidoId: string, estado: EstadoPedido): void {
    const atual = this.pedidos.get(pedidoId);
    if (atual !== undefined) this.gravar({ ...atual, estado }, {});
  }

  xmlAutorizadoDe(pedidoId: string): string | undefined {
    return this.xmls.get(pedidoId);
  }

  xmlEventoDe(pedidoId: string): string | undefined {
    return this.xmlsEvento.get(pedidoId);
  }

  todos(): Pedido[] {
    return [...this.pedidos.values()];
  }

  falharNaProximaCriacaoAposReserva(): void {
    this.falhaAposReserva = true;
  }

  private naFila<T>(operacao: () => T | Promise<T>): Promise<T> {
    const resultado = this.fila.then(() => operacao());
    this.fila = resultado.catch(() => undefined);
    return resultado;
  }

  private async criarAtomico(novo: NovoPedido): Promise<ResultadoCriacao> {
    const existente = this.pedidoDaChave(
      novo.escritorioId,
      novo.chaveIdempotencia,
    );
    if (existente !== undefined) return { pedido: existente, criado: false };
    await Promise.resolve();
    const numeroDps = this.reservarNumero(novo.clienteId, novo.serie);
    if (this.falhaAposReserva) {
      this.falhaAposReserva = false;
      throw new Error('falha simulada depois da reserva do numero');
    }
    const pedido: Pedido = {
      id: `pedido-${++this.sequencia}`,
      escritorioId: novo.escritorioId,
      clienteId: novo.clienteId,
      chaveIdempotencia: novo.chaveIdempotencia,
      hashCorpo: novo.hashCorpo,
      estado: 'PENDENTE',
      serie: novo.serie,
      numeroDps,
      dados: novo.dados,
      tentativas: 0,
      tentativasLocais: 0,
      proximaTentativaEm: null,
      bloqueadoAte: null,
      chaveAcesso: null,
      motivos: [],
      criadoEm: this.agora(),
      cancelamento: null,
    };
    this.inserir(pedido);
    return { pedido, criado: true };
  }

  private reservarNumero(clienteId: string, serie: string): number {
    const chave = `${clienteId}|${serie}`;
    const numero = (this.ultimoNumero.get(chave) ?? 0) + 1;
    this.ultimoNumero.set(chave, numero);
    return numero;
  }

  private doEscritorio(
    escritorioId: string,
    pedidoId: string,
  ): Pedido | undefined {
    const pedido = this.pedidos.get(pedidoId);
    return pedido?.escritorioId === escritorioId ? pedido : undefined;
  }

  private pedidoDaChave(
    escritorioId: string,
    chave: string,
  ): Pedido | undefined {
    const id = this.porChave.get(`${escritorioId}|${chave}`);
    return id === undefined ? undefined : this.pedidos.get(id);
  }

  private paginarResumos(
    escritorioId: string,
    filtro: FiltroListagemPedidos,
  ): PaginaPedidos {
    const posicao =
      filtro.cursor === undefined
        ? undefined
        : decodificarCursor(filtro.cursor);
    const resumos = this.todos()
      .filter(
        (p) =>
          p.escritorioId === escritorioId &&
          (filtro.clienteId === undefined || p.clienteId === filtro.clienteId),
      )
      .map((p) => this.resumoDe(p))
      .sort(maisRecentePrimeiro)
      .filter((r) => posicao === undefined || estaAbaixoDo(r, posicao));
    return paginar(resumos, filtro.limite);
  }

  private resumoDe(pedido: Pedido): ResumoPedido {
    const criadoEm = this.criadosEm.get(pedido.id) ?? new Date(0);
    return {
      id: pedido.id,
      clienteId: pedido.clienteId,
      estado: pedido.estado,
      serie: pedido.serie,
      numeroDps: pedido.numeroDps,
      chaveAcesso: pedido.chaveAcesso,
      motivos: pedido.motivos,
      criadoEm,
      atualizadoEm: criadoEm,
    };
  }

  private gravar(pedido: Pedido, patch: PatchPedido): void {
    this.pedidos.set(pedido.id, pedido);
    if (patch.xmlAutorizado !== undefined)
      this.xmls.set(pedido.id, patch.xmlAutorizado);
    if (patch.xmlEvento !== undefined)
      this.xmlsEvento.set(pedido.id, patch.xmlEvento);
  }
}

// Mais recente primeiro, com id decrescente no desempate: mesma ordem do banco.
function maisRecentePrimeiro(a: ResumoPedido, b: ResumoPedido): number {
  const porData = b.criadoEm.getTime() - a.criadoEm.getTime();
  return porData !== 0 ? porData : comparar(b.id, a.id);
}

function estaAbaixoDo(resumo: ResumoPedido, posicao: PosicaoCursor): boolean {
  const data = resumo.criadoEm.getTime();
  const corte = posicao.criadoEm.getTime();
  return data < corte || (data === corte && resumo.id < posicao.id);
}

function comparar(x: string, y: string): number {
  if (x === y) return 0;
  return x < y ? -1 : 1;
}

function aplicarPatch(pedido: Pedido, patch: PatchPedido): Pedido {
  return {
    ...pedido,
    tentativas: patch.tentativas ?? pedido.tentativas,
    tentativasLocais: patch.tentativasLocais ?? pedido.tentativasLocais,
    proximaTentativaEm:
      patch.proximaTentativaEm !== undefined
        ? patch.proximaTentativaEm
        : pedido.proximaTentativaEm,
    bloqueadoAte:
      patch.bloqueadoAte !== undefined
        ? patch.bloqueadoAte
        : pedido.bloqueadoAte,
    chaveAcesso: patch.chaveAcesso ?? pedido.chaveAcesso,
    motivos: patch.motivos ?? pedido.motivos,
    cancelamento:
      patch.cancelamento !== undefined
        ? patch.cancelamento
        : pedido.cancelamento,
  };
}
