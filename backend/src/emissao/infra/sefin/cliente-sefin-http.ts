import type {
  ClienteSefin,
  ConsultaDps,
  ConsultaEventoCancelamento,
  ContextoCertificado,
  ResultadoEnvio,
  ResultadoEvento,
} from '../../dominio/portas/cliente-sefin';
import { SefinIndisponivel } from '../../dominio/erros';
import type { CofreCertificados } from '../certificados/cofre-certificados';
import { CanalMtls, type RespostaCanal } from './canal-mtls';
import {
  classificarStatus,
  contaComoFalha,
  esperaRetryAfter,
  FalhaSefinIndisponivel,
} from './classificador-erros';
import { DisjuntorSefin } from './disjuntor-sefin';
import {
  caminhoDps,
  caminhoEventos,
  CAMINHO_ENVIO,
  interpretarRespostaEnvio,
  interpretarRespostaEvento,
  lerChaveDps,
  lerXmlNfse,
  lerXmlsDeEvento,
  eventoCancelamentoConfirmado,
  montarCorpoEnvio,
  montarCorpoEvento,
  RespostaIlegivel,
  caminhoNfse,
} from './protocolo-sefin';

export const TIMEOUT_PADRAO_MS = 30_000;
const RETENTATIVAS_429 = 2;
const MOTIVO_ACESSO_NEGADO = 'ACESSO_NEGADO';

export type OpcoesClienteSefin = {
  baseUrl: string;
  ca?: string;
  timeoutMs?: number;
  esperar?: (ms: number) => Promise<void>;
};

const esperarDe = (ms: number): Promise<void> =>
  new Promise((resolver) => setTimeout(resolver, ms));

// Sem log: nada de URL, corpo, CNPJ, certificado ou chave sai daqui.
export class ClienteSefinHttp implements ClienteSefin {
  private readonly canal: CanalMtls;
  private readonly disjuntor = new DisjuntorSefin();
  private readonly esperar: (ms: number) => Promise<void>;

  constructor(cofre: CofreCertificados, opcoes: OpcoesClienteSefin) {
    this.canal = new CanalMtls(cofre, {
      baseUrl: opcoes.baseUrl,
      ca: opcoes.ca,
      timeoutMs: opcoes.timeoutMs ?? TIMEOUT_PADRAO_MS,
    });
    this.esperar = opcoes.esperar ?? esperarDe;
  }

  enviarDps(xml: string, c: ContextoCertificado): Promise<ResultadoEnvio> {
    return this.protegida(
      () => this.decidirEnvio(xml, c),
      (): ResultadoEnvio => ({ tipo: 'INCERTA' }),
    );
  }

  consultarPorDps(idDps: string, c: ContextoCertificado): Promise<ConsultaDps> {
    return this.protegida(
      () => this.decidirConsulta(idDps, c),
      (): ConsultaDps => {
        throw new SefinIndisponivel();
      },
    );
  }

  enviarEvento(
    chaveAcesso: string,
    xml: string,
    c: ContextoCertificado,
  ): Promise<ResultadoEvento> {
    return this.protegida(
      () => this.decidirEvento(chaveAcesso, xml, c),
      (): ResultadoEvento => ({ tipo: 'INCERTO' }),
    );
  }

  consultarEventoCancelamento(
    chaveAcesso: string,
    c: ContextoCertificado,
  ): Promise<ConsultaEventoCancelamento> {
    return this.protegida(
      () => this.decidirConsultaEvento(chaveAcesso, c),
      (): ConsultaEventoCancelamento => {
        throw new SefinIndisponivel();
      },
    );
  }

  private async protegida<T>(
    acao: () => Promise<T>,
    aoIndisponivel: () => T,
  ): Promise<T> {
    try {
      return await this.disjuntor.executar(acao);
    } catch (erro) {
      if (erro instanceof FalhaSefinIndisponivel) return aoIndisponivel();
      throw erro;
    }
  }

  private async decidirEnvio(
    xml: string,
    c: ContextoCertificado,
  ): Promise<ResultadoEnvio> {
    const resposta = await this.requisitar(
      'POST',
      CAMINHO_ENVIO,
      montarCorpoEnvio(xml),
      c,
    );
    switch (classificarStatus(resposta.status)) {
      case 'LIMITE_TAXA':
        return { tipo: 'INCERTA' };
      case 'ACESSO_NEGADO':
        return { tipo: 'REJEITADA', motivos: [MOTIVO_ACESSO_NEGADO] };
    }
    const interpretada = interpretarRespostaEnvio(
      resposta.status,
      resposta.corpo,
    );
    if (interpretada.tipo === 'incerto')
      return this.incerto(resposta.status, { tipo: 'INCERTA' });
    if (interpretada.tipo === 'rejeicao')
      return { tipo: 'REJEITADA', motivos: interpretada.motivos };
    return {
      tipo: 'AUTORIZADA',
      chaveAcesso: interpretada.chaveAcesso,
      xml: interpretada.xml,
    };
  }

  private async decidirEvento(
    chave: string,
    xml: string,
    c: ContextoCertificado,
  ): Promise<ResultadoEvento> {
    const resposta = await this.requisitar(
      'POST',
      caminhoEventos(chave),
      montarCorpoEvento(xml),
      c,
    );
    switch (classificarStatus(resposta.status)) {
      case 'LIMITE_TAXA':
        return { tipo: 'INCERTO' };
      case 'ACESSO_NEGADO':
        return { tipo: 'REJEITADO', motivos: [MOTIVO_ACESSO_NEGADO] };
    }
    const interpretada = interpretarRespostaEvento(
      resposta.status,
      resposta.corpo,
    );
    if (interpretada.tipo === 'incerto')
      return this.incerto(resposta.status, { tipo: 'INCERTO' });
    if (interpretada.tipo === 'rejeicao')
      return { tipo: 'REJEITADO', motivos: interpretada.motivos };
    return { tipo: 'ACEITO', xml: interpretada.xml };
  }

  private async decidirConsultaEvento(
    chave: string,
    c: ContextoCertificado,
  ): Promise<ConsultaEventoCancelamento> {
    const resposta = await this.requisitar(
      'GET',
      caminhoEventos(chave),
      undefined,
      c,
    );
    if (classificarStatus(resposta.status) === 'NAO_ENCONTRADA')
      return { confirmado: false };
    this.exigirSucesso(resposta);
    const xmls = this.lerCorpo(() => lerXmlsDeEvento(resposta.corpo));
    return { confirmado: eventoCancelamentoConfirmado(xmls, chave) };
  }

  private async decidirConsulta(
    idDps: string,
    c: ContextoCertificado,
  ): Promise<ConsultaDps> {
    const cabecalho = await this.requisitar(
      'HEAD',
      caminhoDps(idDps),
      undefined,
      c,
    );
    if (classificarStatus(cabecalho.status) === 'NAO_ENCONTRADA')
      return { existe: false };
    this.exigirSucesso(cabecalho);
    const respostaDps = this.exigirSucesso(
      await this.requisitar('GET', caminhoDps(idDps), undefined, c),
    );
    const chave = this.lerCorpo(() => lerChaveDps(respostaDps.corpo));
    const respostaNfse = this.exigirSucesso(
      await this.requisitar('GET', caminhoNfse(chave), undefined, c),
    );
    const xml = this.lerCorpo(() => lerXmlNfse(respostaNfse.corpo));
    return { existe: true, chaveAcesso: chave, xml };
  }

  private incerto<T>(status: number, resultado: T): T {
    if (contaComoFalha(status)) throw new FalhaSefinIndisponivel();
    return resultado;
  }

  private exigirSucesso(resposta: RespostaCanal): RespostaCanal {
    const categoria = classificarStatus(resposta.status);
    if (categoria === 'SUCESSO') return resposta;
    if (categoria === 'INDISPONIVEL' && contaComoFalha(resposta.status))
      throw new FalhaSefinIndisponivel();
    throw new SefinIndisponivel();
  }

  private lerCorpo<T>(leitura: () => T): T {
    try {
      return leitura();
    } catch (erro) {
      if (erro instanceof RespostaIlegivel) throw new FalhaSefinIndisponivel();
      throw erro;
    }
  }

  // Chama a Sefin; 429 espera o Retry-After e retenta ate RETENTATIVAS_429 vezes. Nao conta no disjuntor.
  private async requisitar(
    metodo: 'GET' | 'POST' | 'HEAD',
    caminho: string,
    corpo: unknown,
    c: ContextoCertificado,
  ): Promise<RespostaCanal> {
    const serializado = corpo === undefined ? undefined : JSON.stringify(corpo);
    for (let tentativa = 0; ; tentativa++) {
      const resposta = await this.canal.requisitar({
        metodo,
        caminho,
        corpo: serializado,
        ...c,
      });
      if (
        classificarStatus(resposta.status) !== 'LIMITE_TAXA' ||
        tentativa === RETENTATIVAS_429
      ) {
        return resposta;
      }
      await this.esperar(
        esperaRetryAfter(textoDe(resposta.headers['retry-after'])),
      );
    }
  }
}

function textoDe(valor: string | string[] | undefined): string | undefined {
  return typeof valor === 'string' ? valor : undefined;
}
