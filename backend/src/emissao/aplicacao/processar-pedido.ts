import { dhEmiDe } from '../dominio/dh-emi';
import { DpsInvalida, type DadosDps } from '../dominio/dps';
import { PedidoNaoEncontrado } from '../dominio/erros';
import type { AssinadorXml } from '../dominio/portas/assinador-xml';
import type {
  ClienteSefin,
  ConsultaDps,
  ContextoCertificado,
  ResultadoEnvio,
} from '../dominio/portas/cliente-sefin';
import type { MontadorDps } from '../dominio/portas/montador-dps';
import type { RepositorioPedidos } from '../dominio/portas/repositorio-pedidos';
import type { Relogio } from '../dominio/portas/relogio';
import type { ValidadorXsd } from '../dominio/portas/validador-xsd';
import { backoff, type Pedido } from '../dominio/pedido';
import { montarIdDps } from '../dominio/valores/id-dps';
import { NumeroDps, Serie } from '../dominio/valores/numero-dps';

export type EntradaProcessarPedido = { escritorioId: string; pedidoId: string };

export type ConfigProcessarPedido = {
  ambiente: DadosDps['ambiente'];
  bloqueioMs: number;
  maximoTentativasLocais: number;
};

const FALHA_LOCAL_REPETIDA = 'FALHA_LOCAL_REPETIDA';
const CODIGO_DPS_DUPLICADA = 'E0014';
const MAXIMO_MOTIVOS = 10;
const MAXIMO_CARACTERES_MOTIVO = 200;

// Um passo da maquina de estados: cada chamada faz no maximo uma transicao.
export class ProcessarPedido {
  constructor(
    private readonly pedidos: RepositorioPedidos,
    private readonly montador: MontadorDps,
    private readonly validador: ValidadorXsd,
    private readonly assinador: AssinadorXml,
    private readonly sefin: ClienteSefin,
    private readonly relogio: Relogio,
    private readonly config: ConfigProcessarPedido,
  ) {}

  async executar(entrada: EntradaProcessarPedido): Promise<void> {
    const pedido = await this.pedidos.obter(
      entrada.escritorioId,
      entrada.pedidoId,
    );
    if (pedido === null) throw new PedidoNaoEncontrado();
    const agora = this.relogio.agora();
    switch (pedido.estado) {
      case 'PENDENTE':
        return this.enviarPendente(pedido, agora);
      case 'ENVIANDO':
        return this.tratarEnvioInterrompido(pedido, agora);
      case 'INCERTA':
        return this.consultarIncerta(pedido, agora);
      default:
        return;
    }
  }

  private async enviarPendente(pedido: Pedido, agora: Date): Promise<void> {
    if (estaAdiado(pedido, agora)) return;
    let xmlAssinado: string;
    try {
      xmlAssinado = await this.prepararXml(pedido, agora);
    } catch (erro) {
      return this.tratarFalhaLocal(pedido, erro, agora);
    }
    const iniciou = await this.pedidos.transitar(
      pedido.escritorioId,
      pedido.id,
      'PENDENTE',
      'ENVIANDO',
      {
        tentativas: pedido.tentativas + 1,
        bloqueadoAte: new Date(agora.getTime() + this.config.bloqueioMs),
      },
    );
    if (iniciou) await this.enviar(pedido, xmlAssinado, agora);
  }

  // Tudo que pode falhar localmente roda antes de ENVIANDO, sem envio externo.
  private async prepararXml(pedido: Pedido, agora: Date): Promise<string> {
    const xml = this.montador.montar(this.montarDps(pedido, agora));
    await this.validador.validar(xml);
    return this.assinador.assinar(xml, pedido.escritorioId, pedido.clienteId);
  }

  private montarDps(pedido: Pedido, agora: Date): DadosDps {
    return {
      ...pedido.dados,
      serie: pedido.serie,
      numero: pedido.numeroDps,
      emitidaEm: dhEmiDe(agora),
      ambiente: this.config.ambiente,
    };
  }

  private async tratarFalhaLocal(
    pedido: Pedido,
    erro: unknown,
    agora: Date,
  ): Promise<void> {
    if (erro instanceof DpsInvalida) {
      await this.pedidos.transitar(
        pedido.escritorioId,
        pedido.id,
        'PENDENTE',
        'REJEITADA',
        {
          motivos: erro.motivos,
        },
      );
      return;
    }
    const tentativasLocais = pedido.tentativasLocais + 1;
    await this.pedidos.reagendar(pedido.escritorioId, pedido.id, 'PENDENTE', {
      tentativasLocais,
      proximaTentativaEm: backoff(tentativasLocais, agora),
    });
    if (tentativasLocais >= this.config.maximoTentativasLocais) {
      await this.pedidos.transitar(
        pedido.escritorioId,
        pedido.id,
        'PENDENTE',
        'REJEITADA',
        {
          motivos: [FALHA_LOCAL_REPETIDA],
        },
      );
    }
  }

  // Nunca reenvia direto: envio sem resposta pode ter chegado na Sefin.
  private async enviar(
    pedido: Pedido,
    xml: string,
    agora: Date,
  ): Promise<void> {
    let resultado: ResultadoEnvio;
    try {
      resultado = await this.sefin.enviarDps(xml, contexto(pedido));
    } catch {
      return this.marcarIncerta(pedido, agora);
    }
    return this.aplicarResultadoDoEnvio(pedido, resultado, agora);
  }

  private async aplicarResultadoDoEnvio(
    pedido: Pedido,
    resultado: ResultadoEnvio,
    agora: Date,
  ): Promise<void> {
    switch (resultado.tipo) {
      case 'AUTORIZADA':
        await this.pedidos.transitar(
          pedido.escritorioId,
          pedido.id,
          'ENVIANDO',
          'AUTORIZADA',
          {
            chaveAcesso: resultado.chaveAcesso,
            xmlAutorizado: resultado.xml,
            bloqueadoAte: null,
          },
        );
        return;
      case 'REJEITADA':
        // DPS duplicada: a anterior pode ter sido autorizada. Consulta antes de rejeitar.
        if (indicaDpsDuplicada(resultado.motivos)) {
          return this.marcarIncerta(pedido, agora);
        }
        await this.pedidos.transitar(
          pedido.escritorioId,
          pedido.id,
          'ENVIANDO',
          'REJEITADA',
          { motivos: limitarMotivos(resultado.motivos) },
        );
        return;
      case 'INCERTA':
        return this.marcarIncerta(pedido, agora);
    }
  }

  private async tratarEnvioInterrompido(
    pedido: Pedido,
    agora: Date,
  ): Promise<void> {
    if (pedido.bloqueadoAte !== null && pedido.bloqueadoAte > agora) return;
    await this.marcarIncerta(pedido, agora);
  }

  private async marcarIncerta(pedido: Pedido, agora: Date): Promise<void> {
    await this.pedidos.transitar(
      pedido.escritorioId,
      pedido.id,
      'ENVIANDO',
      'INCERTA',
      {
        proximaTentativaEm: backoff(pedido.tentativas, agora),
      },
    );
  }

  private async consultarIncerta(pedido: Pedido, agora: Date): Promise<void> {
    if (estaAdiado(pedido, agora)) return;
    let consulta: ConsultaDps;
    try {
      consulta = await this.sefin.consultarPorDps(
        idDpsDe(pedido),
        contexto(pedido),
      );
    } catch {
      const tentativas = pedido.tentativas + 1;
      await this.pedidos.reagendar(pedido.escritorioId, pedido.id, 'INCERTA', {
        tentativas,
        proximaTentativaEm: backoff(tentativas, agora),
      });
      return;
    }
    if (consulta.existe) {
      await this.pedidos.transitar(
        pedido.escritorioId,
        pedido.id,
        'INCERTA',
        'AUTORIZADA',
        {
          chaveAcesso: consulta.chaveAcesso,
          xmlAutorizado: consulta.xml,
          proximaTentativaEm: null,
        },
      );
      return;
    }
    await this.pedidos.transitar(
      pedido.escritorioId,
      pedido.id,
      'INCERTA',
      'PENDENTE',
      {
        proximaTentativaEm: backoff(pedido.tentativas, agora),
      },
    );
  }
}

function indicaDpsDuplicada(motivos: string[]): boolean {
  return motivos.some((motivo) => motivo.startsWith(CODIGO_DPS_DUPLICADA));
}

function limitarMotivos(motivos: string[]): string[] {
  return motivos
    .slice(0, MAXIMO_MOTIVOS)
    .map((motivo) => motivo.slice(0, MAXIMO_CARACTERES_MOTIVO));
}

function estaAdiado(pedido: Pedido, agora: Date): boolean {
  return (
    pedido.proximaTentativaEm !== null && pedido.proximaTentativaEm > agora
  );
}

function contexto(pedido: Pedido): ContextoCertificado {
  return { escritorioId: pedido.escritorioId, clienteId: pedido.clienteId };
}

function idDpsDe(pedido: Pedido): string {
  return montarIdDps({
    municipio: pedido.dados.prestador.municipio,
    cnpj: pedido.dados.prestador.cnpj,
    serie: Serie.de(pedido.serie),
    numero: NumeroDps.de(pedido.numeroDps),
  });
}
