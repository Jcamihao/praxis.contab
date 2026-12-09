import { Logger } from '@nestjs/common';
import { AliquotasService, type AliquotasNominais } from './aliquotas.service';
import { CacheClassificacao, VALIDADE_CLASSIFICACAO_MS } from './cache';
import { ClassificacaoClient } from './classificacao.client';
import { DisjuntorRtc } from './disjuntor';
import { RtcContratoError, RtcEntradaInvalidaError } from './erros';
import type { OpcoesCliente } from './http-com-retry';
import {
  RegimeRegularClient,
  type ErroItemRegime,
  type RespostaRegime,
} from './regime-regular.client';
import {
  SimplesNacionalClient,
  type ErroItemSimples,
  type RespostaSimples,
} from './simples-nacional.client';
import type {
  CodigoAvisoClassificacao,
  EntradaValidacaoClassificacao,
  ItemRtc,
  OperacaoRtc,
  ResultadoItemRtc,
  ResultadoRtc,
} from './tipos';

export interface ConfigRtc {
  regimeRegularUrl: string;
  simplesNacionalUrl: string;
}

// Alíquotas nominais são obrigatórias a partir desta data (fato gerador) e proibidas antes.
export const DATA_ALIQUOTAS_OBRIGATORIAS = '2027-01-01';
const VERSAO_OPERACAO_REGIME = '1.0.0';
const VERSAO_OPERACAO_SIMPLES = '2.0.0';
const ESTADOS_CALCULADOS = new Set(['CALCULADO', 'CALCULO_SIMULADO']);
const DESCRICAO_NAO_CALCULADO =
  'Item não calculado: cAtivSN ausente, desconhecido ou inadmissível para o tpDoc';
const CODIGO_ESTADO_INESPERADO = 'ESTADO_INESPERADO';
const logger = new Logger('IntegracaoRtc');

type BuscarDescricao = (codigo: string) => Promise<string | undefined>;

// Fachada única do núcleo: escolhe a calculadora pelo crt (1 -> Simples, 3 -> regime regular).
// Sem persistência: entra operação, sai resultado.
export class RtcFacade {
  private readonly regime: RegimeRegularClient;
  private readonly simples: SimplesNacionalClient;
  private readonly aliquotas: AliquotasService;
  private readonly classificacao: ClassificacaoClient;
  private readonly cacheClassificacao: CacheClassificacao;
  private readonly agora: () => number;

  constructor(config: ConfigRtc, opcoes: OpcoesCliente = {}) {
    const regimeUrl = config.regimeRegularUrl.replace(/\/$/, '');
    const simplesUrl = config.simplesNacionalUrl.replace(/\/$/, '');
    const opcoesRegime = {
      ...opcoes,
      disjuntor: new DisjuntorRtc('REGIME_REGULAR', opcoes.agora),
    };
    const opcoesSimples = {
      ...opcoes,
      disjuntor: new DisjuntorRtc('SIMPLES_NACIONAL', opcoes.agora),
    };
    this.regime = new RegimeRegularClient(regimeUrl, opcoesRegime);
    this.simples = new SimplesNacionalClient(simplesUrl, opcoesSimples);
    this.aliquotas = new AliquotasService(regimeUrl, opcoesRegime);
    // Disjuntor próprio: a validação é só aviso e não pode bloquear o cálculo.
    this.classificacao = new ClassificacaoClient(regimeUrl, {
      ...opcoes,
      disjuntor: new DisjuntorRtc('REGIME_REGULAR', opcoes.agora),
    });
    this.agora = opcoes.agora ?? Date.now;
    this.cacheClassificacao = new CacheClassificacao(
      VALIDADE_CLASSIFICACAO_MS,
      this.agora,
    );
  }

  // Aviso, nunca erro: qualquer falha na consulta (rede, 5xx, disjuntor, contrato) devolve
  // menos avisos e não muda o item. Só o nome da classe do erro vai para o log.
  async validarClassificacao(
    entrada: EntradaValidacaoClassificacao,
  ): Promise<CodigoAvisoClassificacao[]> {
    try {
      const { cClassTrib, nbs, ncm, data } = entrada;
      // Entrada vem do XML (não confiável): fora do formato, não consulta.
      if (
        !/^\d{6}$/.test(cClassTrib ?? '') ||
        !/^\d{4}-\d{2}-\d{2}$/.test(data)
      )
        return [];
      const versao = await this.regime.versao();

      const existe = await this.consultaClassificacao(
        versao,
        `class|${cClassTrib}|${data}`,
        () => this.classificacao.classTribExiste(cClassTrib, data),
      );
      if (existe === undefined) return [];
      if (!existe) return ['CLASSIFICACAO_INEXISTENTE'];

      const avisos: CodigoAvisoClassificacao[] = [];
      if (nbs && /^\d{9}$/.test(nbs)) {
        const ok = await this.consultaClassificacao(
          versao,
          `nbs|${cClassTrib}|${nbs}|${data}`,
          () => this.classificacao.nbsValido(cClassTrib, nbs, data),
        );
        if (ok === false) avisos.push('NBS_INCOMPATIVEL');
      }
      if (ncm && /^(\d{2}|\d{8})$/.test(ncm)) {
        const ok = await this.consultaClassificacao(
          versao,
          `ncm|${cClassTrib}|${ncm}|${data}`,
          () => this.classificacao.ncmValido(cClassTrib, ncm, data),
        );
        if (ok === false) avisos.push('NCM_INCOMPATIVEL');
      }
      return avisos;
    } catch (erro) {
      logger.warn(`validação de classificação ignorada: ${nomeDoErro(erro)}`);
      return [];
    }
  }

  // Cache só para resposta válida (true/false). Falha devolve undefined e não é guardada.
  private async consultaClassificacao(
    versao: string,
    chave: string,
    consultar: () => Promise<boolean>,
  ): Promise<boolean | undefined> {
    const emCache = this.cacheClassificacao.ler(chave, versao);
    if (emCache !== undefined) return emCache;
    try {
      const valido = await consultar();
      this.cacheClassificacao.gravar(chave, versao, valido);
      return valido;
    } catch (erro) {
      logger.warn(`consulta de classificação falhou: ${nomeDoErro(erro)}`);
      return undefined;
    }
  }

  calcular(op: OperacaoRtc): Promise<ResultadoRtc> {
    if (op.baseNfse && op.crt === 3) return this.calcularComBaseNfse(op);
    if (op.crt === 1) return this.calcularSimples(op);
    if (op.crt === 3) return this.calcularRegimeRegular(op);
    throw new Error(`crt ${String(op.crt)} fora do escopo do núcleo`);
  }

  private async calcularComBaseNfse(op: OperacaoRtc): Promise<ResultadoRtc> {
    const ano = Number(dataDo(op.dhFatoGerador).slice(0, 4));
    const baseCalculo = await this.regime.baseNfse(ano, op.baseNfse!, op.id);
    const operacao = {
      ...op,
      baseNfse: undefined,
      itens: op.itens.map((item) => ({ ...item, baseCalculo })),
    };
    const resultado = await this.calcularRegimeRegular(operacao);
    return {
      ...resultado,
      itens: resultado.itens.map((item) => ({ ...item, baseCalculo })),
    };
  }

  private async calcularRegimeRegular(op: OperacaoRtc): Promise<ResultadoRtc> {
    const data = dataDo(op.dhFatoGerador);
    exigir(typeof op.id === 'string' && op.id !== '', 'id');
    exigir(/^[A-Z]{2}$/.test(String(op.uf)), 'uf');
    exigir(inteiroEntre(op.municipio, 0, 9_999_999), 'municipio');
    exigir(Array.isArray(op.itens) && op.itens.length > 0, 'itens');
    const aliquotas =
      data >= DATA_ALIQUOTAS_OBRIGATORIAS
        ? await this.aliquotasDe(data, op)
        : undefined;

    const corpo = {
      id: op.id,
      versao: VERSAO_OPERACAO_REGIME,
      dhFatoGerador: op.dhFatoGerador,
      municipio: op.municipio,
      uf: op.uf,
      tpDoc: op.tpDoc,
      itens: op.itens.map((i) => ({
        numero: i.numero,
        ncm: i.ncm,
        nbs: i.nbs,
        cst: i.cst,
        cClassTrib: i.cClassTrib,
        baseCalculo: i.baseCalculo,
        quantidade: i.quantidade,
        unidade: i.unidade,
        aliquotasNominais: aliquotas && {
          cbs: aliquotas.cbs,
          ibsEstadual: aliquotas.ibsEstadual,
          ibsMunicipal: aliquotas.ibsMunicipal,
        },
      })),
    };

    const resposta = await this.regime.calcular(corpo, op.id);
    const versao = await this.regime.versao();
    const itens = await Promise.all(
      op.itens.map((i) => this.mapearItemRegime(i, resposta)),
    );
    return { calculadora: 'REGIME_REGULAR', versao, itens };
  }

  private aliquotasDe(
    data: string,
    op: OperacaoRtc,
  ): Promise<AliquotasNominais> {
    exigir(inteiroEntre(op.codigoUf, 1, 99), 'codigoUf');
    return this.aliquotas.obter(data, op.codigoUf, op.municipio);
  }

  private async calcularSimples(op: OperacaoRtc): Promise<ResultadoRtc> {
    const data = dataDo(op.dhFatoGerador);
    exigir(typeof op.id === 'string' && op.id !== '', 'id');
    exigir(Array.isArray(op.itens) && op.itens.length > 0, 'itens');
    // tpRegimeIBSCBS fica de fora de propósito: CRT 1 calcula sem ele; com ele a calculadora rejeita (VSN-018).
    const corpo = {
      id: op.id,
      versao: VERSAO_OPERACAO_SIMPLES,
      data,
      tpDoc: op.tpDoc,
      CRT: '1',
      itens: op.itens.map((i) => ({
        numero: i.numero,
        cAtivSN: i.cAtivSN,
        cClassTrib: i.cClassTrib,
        baseCalculo: i.baseCalculo,
        // O núcleo ainda não tem IS para o Simples: 0.00 é o valor que a calculadora exige quando não há IS.
        valorImpostoSeletivo: '0.00',
        pIBSSN: i.pIBSSN,
        pCBSSN: i.pCBSSN,
      })),
    };

    const resposta = await this.simples.calcular(corpo, op.id);
    const versao = await this.simples.versao();
    const itens = await Promise.all(
      op.itens.map((i) => this.mapearItemSimples(i, resposta)),
    );
    return { calculadora: 'SIMPLES_NACIONAL', versao, itens };
  }

  private async mapearItemRegime(
    item: ItemRtc,
    resposta: RespostaRegime,
  ): Promise<ResultadoItemRtc> {
    const obj = resposta.objetos.find((o) => o.nObj === item.numero);
    if (!obj)
      throw new RtcContratoError('REGIME_REGULAR', 200, ['ITEM_AUSENTE']);

    if (ESTADOS_CALCULADOS.has(obj.estadoItem)) {
      const g = obj.tribCalc?.IBSCBS?.gIBSCBS;
      const vCbs = texto(g?.gCBS?.vCBS);
      const vIbs = texto(g?.vIBS);
      if (vCbs === undefined || vIbs === undefined) {
        throw new RtcContratoError('REGIME_REGULAR', 200, [
          'TRIBUTOS_AUSENTES',
        ]);
      }
      return {
        numero: item.numero,
        estado: 'SIMULADO',
        vCbs,
        vIbs,
        vIs: texto(obj.tribCalc?.IS?.vIS),
        memoriaCalculo: memoria([
          obj.tribCalc?.IBSCBS?.memoriaCalculo?.cbs,
          obj.tribCalc?.IBSCBS?.memoriaCalculo?.ibsUF,
          obj.tribCalc?.IBSCBS?.memoriaCalculo?.ibsMun,
          g?.gIBSUF?.memoriaCalculo,
          g?.gIBSMun?.memoriaCalculo,
          g?.gCBS?.memoriaCalculo,
        ]),
      };
    }
    return this.erroDoItem(item.numero, obj.estadoItem, obj.erros, (c) =>
      this.regime.descricaoErro(c),
    );
  }

  private async mapearItemSimples(
    item: ItemRtc,
    resposta: RespostaSimples,
  ): Promise<ResultadoItemRtc> {
    const obj = resposta.objetos.find((o) => o.nObj === item.numero);
    if (!obj)
      throw new RtcContratoError('SIMPLES_NACIONAL', 200, ['ITEM_AUSENTE']);

    if (ESTADOS_CALCULADOS.has(obj.estadoItem)) {
      const vCbs = texto(obj.tribCalc?.vCBSSN);
      const vIbs = texto(obj.tribCalc?.vIBSSN);
      if (vCbs === undefined || vIbs === undefined) {
        throw new RtcContratoError('SIMPLES_NACIONAL', 200, [
          'TRIBUTOS_AUSENTES',
        ]);
      }
      return {
        numero: item.numero,
        estado: 'SIMULADO',
        vCbs,
        vIbs,
        vIs: texto(obj.tribCalc?.IS?.valor),
      };
    }
    return this.erroDoItem(item.numero, obj.estadoItem, obj.erros, (c) =>
      this.simples.descricaoErro(c),
    );
  }

  private async erroDoItem(
    numero: number,
    estado: string,
    erros: Array<ErroItemRegime | ErroItemSimples> | undefined,
    buscarDescricao: BuscarDescricao,
  ): Promise<ResultadoItemRtc> {
    const raiz = erros?.[0];
    if (!raiz?.code) {
      // Sem código de erro da calculadora: nunca vira SIMULADO, o estado vai explícito.
      if (estado === 'NAO_CALCULADO') {
        return {
          numero,
          estado: 'ERRO',
          erro: { codigo: 'NAO_CALCULADO', descricao: DESCRICAO_NAO_CALCULADO },
        };
      }
      return {
        numero,
        estado: 'ERRO',
        erro: {
          codigo: CODIGO_ESTADO_INESPERADO,
          descricao: `Calculadora devolveu o estado ${String(estado)} sem erro detalhado`,
        },
      };
    }
    const descricao =
      raiz.detail ??
      raiz.title ??
      // Descrição é só texto de apoio: se o catálogo falhar, o item segue com o estado.
      (await buscarDescricao(raiz.code).catch(() => undefined)) ??
      estado;
    return { numero, estado: 'ERRO', erro: { codigo: raiz.code, descricao } };
  }
}

// Data do fato gerador (AAAA-MM-DD): a data de calendário do PRÓPRIO texto, no fuso escrito nele.
// É o que a calculadora usa (OffsetDateTime.toLocalDate()) e o que a lei chama de "data do fato
// gerador". Ex.: 2026-12-31T23:30:00-03:00 é 2026-12-31 (e não 2027-01-01 em UTC): sem alíquotas nominais.
function dataDo(dhFatoGerador: unknown): string {
  const data =
    typeof dhFatoGerador === 'string' ? dhFatoGerador.slice(0, 10) : '';
  const instante = new Date(`${data}T00:00:00Z`).getTime();
  const valida =
    /^\d{4}-\d{2}-\d{2}$/.test(data) &&
    !Number.isNaN(instante) &&
    new Date(instante).toISOString().startsWith(data);
  return exigir(valida, 'dhFatoGerador') && data;
}

function nomeDoErro(erro: unknown): string {
  const nome = (erro as { name?: unknown } | null)?.name;
  return typeof nome === 'string' ? nome : 'desconhecido';
}

function exigir(condicao: boolean, campo: string): true {
  if (!condicao) throw new RtcEntradaInvalidaError(campo);
  return true;
}

function inteiroEntre(valor: unknown, min: number, max: number): boolean {
  return (
    Number.isInteger(valor) &&
    (valor as number) >= min &&
    (valor as number) <= max
  );
}

// Valor copiado da resposta: só string ("42.20"). Número JSON já perdeu o formato (0.10 vira 0.1)
// e a calculadora sempre serializa dinheiro como string: número é desvio de contrato, não passa por float.
function texto(valor: unknown): string | undefined {
  return typeof valor === 'string' ? valor : undefined;
}

function memoria(textos: Array<string | undefined>): string | undefined {
  const distintos = [...new Set(textos.filter((t): t is string => !!t))];
  return distintos.length > 0 ? distintos.join('\n') : undefined;
}
