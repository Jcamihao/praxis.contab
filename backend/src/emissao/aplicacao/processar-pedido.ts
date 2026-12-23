import { dhEmiDe } from '../dominio/dh-emi';
import { DpsInvalida, type DadosDps } from '../dominio/dps';
import { PedidoNaoEncontrado } from '../dominio/erros';
import type { AssinadorXml } from '../dominio/portas/assinador-xml';
import type {
  ClienteSefin,
  ConsultaDps,
  ContextoCertificado,
  ResultadoEnvio,
  ResultadoEvento,
} from '../dominio/portas/cliente-sefin';
import type { MontadorDps } from '../dominio/portas/montador-dps';
import type { MontadorEventoCancelamento } from '../dominio/portas/montador-evento';
import type { EntregaConferencia } from '../dominio/portas/entrega-conferencia';
import type { CancelamentoRegistrado } from '../dominio/cancelamento';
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
    private readonly montadorEvento: MontadorEventoCancelamento,
    private readonly validador: ValidadorXsd,
    private readonly validadorEvento: ValidadorXsd,
    private readonly assinador: AssinadorXml,
    private readonly sefin: ClienteSefin,
    private readonly relogio: Relogio,
    private readonly entrega: EntregaConferencia,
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
      case 'CANCELANDO':
        return this.enviarCancelamento(pedido, agora);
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
      case 'AUTORIZADA': {
        const aplicou = await this.pedidos.transitar(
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
        if (aplicou) await this.entregarNota(pedido, resultado.xml);
        return;
      }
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
      const aplicou = await this.pedidos.transitar(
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
      if (aplicou) await this.entregarNota(pedido, consulta.xml);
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

  // Entrega depois do commit da autorizacao: nunca volta o pedido e nunca derruba o passo.
  // O adaptador loga e agenda as novas tentativas; aqui so impedimos que a falha vaze.
  private async entregarNota(pedido: Pedido, xml: string): Promise<void> {
    try {
      await this.entrega.entregar({
        escritorioId: pedido.escritorioId,
        clienteId: pedido.clienteId,
        xmlAutorizado: xml,
      });
    } catch {
      // falha de entrega: o adaptador cuida da nova tentativa
    }
  }

  // Cancelamento: igual ao envio da DPS, nunca reenvia as cegas. Ja tentou? Consulta antes.
  private async enviarCancelamento(pedido: Pedido, agora: Date): Promise<void> {
    if (estaAdiado(pedido, agora)) return;
    const cancelamento = pedido.cancelamento;
    const chaveAcesso = pedido.chaveAcesso;
    if (cancelamento === null || chaveAcesso === null) return;
    if (pedido.tentativas > 0) {
      const confirmado = await this.cancelamentoConfirmado(pedido, agora);
      if (confirmado !== false) return;
    }
    let xmlAssinado: string;
    try {
      xmlAssinado = await this.prepararXmlEvento(pedido, cancelamento, agora);
    } catch (erro) {
      return this.tratarFalhaLocalCancelamento(pedido, erro, agora);
    }
    const tentativas = pedido.tentativas + 1;
    await this.pedidos.reagendar(pedido.escritorioId, pedido.id, 'CANCELANDO', {
      tentativas,
      bloqueadoAte: new Date(agora.getTime() + this.config.bloqueioMs),
    });
    let resultado: ResultadoEvento;
    try {
      resultado = await this.sefin.enviarEvento(
        chaveAcesso,
        xmlAssinado,
        contexto(pedido),
      );
    } catch {
      resultado = { tipo: 'INCERTO' };
    }
    return this.aplicarResultadoDoEvento(pedido, resultado, agora);
  }

  // true = evento ja registrado (conclui sem reenviar); undefined = adiar para nova rodada.
  private async cancelamentoConfirmado(
    pedido: Pedido,
    agora: Date,
  ): Promise<boolean | undefined> {
    try {
      const consulta = await this.sefin.consultarEventoCancelamento(
        pedido.chaveAcesso ?? '',
        contexto(pedido),
      );
      if (!consulta.confirmado) return false;
    } catch {
      await this.pedidos.reagendar(
        pedido.escritorioId,
        pedido.id,
        'CANCELANDO',
        { proximaTentativaEm: backoff(pedido.tentativas, agora) },
      );
      return undefined;
    }
    await this.pedidos.transitar(
      pedido.escritorioId,
      pedido.id,
      'CANCELANDO',
      'CANCELADA',
      { motivos: [], proximaTentativaEm: null },
    );
    return true;
  }

  private async prepararXmlEvento(
    pedido: Pedido,
    cancelamento: CancelamentoRegistrado,
    agora: Date,
  ): Promise<string> {
    const xml = this.montadorEvento.montar({
      chaveAcesso: pedido.chaveAcesso ?? '',
      ambiente: this.config.ambiente,
      cnpjPrestador: pedido.dados.prestador.cnpj,
      motivoCodigo: cancelamento.motivoCodigo,
      justificativa: cancelamento.justificativa,
      geradoEm: dhEmiDe(agora),
    });
    await this.validadorEvento.validar(xml);
    return this.assinador.assinar(xml, pedido.escritorioId, pedido.clienteId);
  }

  // Falha local no cancelamento nao anula a nota: volta para AUTORIZADA apos o limite.
  private async tratarFalhaLocalCancelamento(
    pedido: Pedido,
    erro: unknown,
    agora: Date,
  ): Promise<void> {
    if (erro instanceof DpsInvalida) {
      await this.pedidos.transitar(
        pedido.escritorioId,
        pedido.id,
        'CANCELANDO',
        'AUTORIZADA',
        { motivos: limitarMotivos(erro.motivos) },
      );
      return;
    }
    const tentativasLocais = pedido.tentativasLocais + 1;
    await this.pedidos.reagendar(pedido.escritorioId, pedido.id, 'CANCELANDO', {
      tentativasLocais,
      proximaTentativaEm: backoff(tentativasLocais, agora),
    });
    if (tentativasLocais >= this.config.maximoTentativasLocais) {
      await this.pedidos.transitar(
        pedido.escritorioId,
        pedido.id,
        'CANCELANDO',
        'AUTORIZADA',
        {
          motivos: [FALHA_LOCAL_REPETIDA],
        },
      );
    }
  }

  // Aceito vira CANCELADA com o evento retornado pela Sefin; rejeicao devolve a nota valida.
  private async aplicarResultadoDoEvento(
    pedido: Pedido,
    resultado: ResultadoEvento,
    agora: Date,
  ): Promise<void> {
    switch (resultado.tipo) {
      case 'ACEITO':
        await this.pedidos.transitar(
          pedido.escritorioId,
          pedido.id,
          'CANCELANDO',
          'CANCELADA',
          {
            xmlEvento: resultado.xml,
            motivos: [],
            bloqueadoAte: null,
            proximaTentativaEm: null,
          },
        );
        return;
      case 'REJEITADO':
        await this.pedidos.transitar(
          pedido.escritorioId,
          pedido.id,
          'CANCELANDO',
          'AUTORIZADA',
          {
            motivos: limitarMotivos(resultado.motivos),
            bloqueadoAte: null,
            proximaTentativaEm: null,
          },
        );
        return;
      case 'INCERTO':
        await this.pedidos.reagendar(
          pedido.escritorioId,
          pedido.id,
          'CANCELANDO',
          { proximaTentativaEm: backoff(pedido.tentativas + 1, agora) },
        );
    }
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
