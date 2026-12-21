import {
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ErroDominio } from '../../dominio/erros';
import type { Relogio } from '../../dominio/portas/relogio';
import type { RepositorioPedidos } from '../../dominio/portas/repositorio-pedidos';
import type { ProcessarPedido } from '../../aplicacao/processar-pedido';

export type ConfigLacoEmissao = {
  ligado: boolean;
  intervaloMs: number;
};

const CODIGO_ERRO_INESPERADO = 'ERRO_INESPERADO';

// Worker: reivindica um pedido, processa um passo e repete. Sem pedido, espera intervaloMs.
// Erro de um passo e registrado so com o codigo: nunca derruba o laco nem loga dados do pedido.
export class LacoEmissao implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LacoEmissao.name);
  private rodando = false;
  private temporizador: NodeJS.Timeout | null = null;
  private passoEmAndamento: Promise<boolean> | null = null;

  constructor(
    private readonly pedidos: Pick<RepositorioPedidos, 'reivindicarProximo'>,
    private readonly processar: Pick<ProcessarPedido, 'executar'>,
    private readonly relogio: Relogio,
    private readonly config: ConfigLacoEmissao,
  ) {}

  onModuleInit(): void {
    this.iniciar();
  }

  async onModuleDestroy(): Promise<void> {
    await this.parar();
  }

  iniciar(): void {
    if (!this.config.ligado || this.rodando) return;
    this.rodando = true;
    this.agendar(0);
  }

  // Para de agendar e aguarda o passo em andamento terminar.
  async parar(): Promise<void> {
    this.rodando = false;
    if (this.temporizador !== null) clearTimeout(this.temporizador);
    this.temporizador = null;
    await this.passoEmAndamento;
  }

  // Um passo: true se processou algum pedido.
  async rodarUmPasso(): Promise<boolean> {
    const reivindicado = await this.pedidos.reivindicarProximo(
      this.relogio.agora(),
    );
    if (reivindicado === null) return false;
    await this.processar.executar(reivindicado);
    return true;
  }

  private agendar(atrasoMs: number): void {
    this.temporizador = setTimeout(() => void this.ciclo(), atrasoMs);
  }

  private async ciclo(): Promise<void> {
    this.temporizador = null;
    this.passoEmAndamento = this.passoSeguro();
    const processou = await this.passoEmAndamento;
    this.passoEmAndamento = null;
    if (this.rodando) this.agendar(processou ? 0 : this.config.intervaloMs);
  }

  private async passoSeguro(): Promise<boolean> {
    try {
      return await this.rodarUmPasso();
    } catch (erro) {
      this.logger.warn(`falha no passo do worker: ${codigoDe(erro)}`);
      return false;
    }
  }
}

function codigoDe(erro: unknown): string {
  return erro instanceof ErroDominio ? erro.codigo : CODIGO_ERRO_INESPERADO;
}
