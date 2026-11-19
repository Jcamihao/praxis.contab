import { AliquotasService } from './aliquotas.service';
import { RtcContratoError } from './erros';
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
const ESTADOS_CALCULADOS_REGIME = new Set(['CALCULADO', 'CALCULO_SIMULADO']);
const DESCRICAO_NAO_CALCULADO =
  'Item não calculado: cAtivSN ausente, desconhecido ou inadmissível para o tpDoc';

type BuscarDescricao = (codigo: string) => Promise<string | undefined>;

// Fachada única do núcleo: escolhe a calculadora pelo crt (1 -> Simples, 3 -> regime regular).
// Sem persistência: entra operação, sai resultado.
export class RtcFacade {
  private readonly regime: RegimeRegularClient;
  private readonly simples: SimplesNacionalClient;
  private readonly aliquotas: AliquotasService;

  constructor(config: ConfigRtc, opcoes: OpcoesCliente = {}) {
    const regimeUrl = config.regimeRegularUrl.replace(/\/$/, '');
    const simplesUrl = config.simplesNacionalUrl.replace(/\/$/, '');
    this.regime = new RegimeRegularClient(regimeUrl, opcoes);
    this.simples = new SimplesNacionalClient(simplesUrl, opcoes);
    this.aliquotas = new AliquotasService(regimeUrl, opcoes);
  }

  calcular(op: OperacaoRtc): Promise<ResultadoRtc> {
    if (op.crt === 1) return this.calcularSimples(op);
    if (op.crt === 3) return this.calcularRegimeRegular(op);
    throw new Error(`crt ${String(op.crt)} fora do escopo do núcleo`);
  }

  private async calcularRegimeRegular(op: OperacaoRtc): Promise<ResultadoRtc> {
    const data = dataDo(op.dhFatoGerador);
    const aliquotas =
      data >= DATA_ALIQUOTAS_OBRIGATORIAS
        ? await this.aliquotas.obter(data, op.codigoUf, op.municipio)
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

  private async calcularSimples(op: OperacaoRtc): Promise<ResultadoRtc> {
    const data = dataDo(op.dhFatoGerador);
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

    if (ESTADOS_CALCULADOS_REGIME.has(obj.estadoItem)) {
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

    if (obj.estadoItem === 'CALCULADO') {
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
    if (!raiz && estado === 'NAO_CALCULADO') {
      return {
        numero,
        estado: 'ERRO',
        erro: { codigo: 'NAO_CALCULADO', descricao: DESCRICAO_NAO_CALCULADO },
      };
    }
    const codigo = raiz?.code ?? estado;
    const descricao =
      raiz?.detail ??
      raiz?.title ??
      (raiz?.code ? await buscarDescricao(raiz.code) : undefined) ??
      estado;
    return { numero, estado: 'ERRO', erro: { codigo, descricao } };
  }
}

// Data do fato gerador (AAAA-MM-DD) como a calculadora a lê: pela data local do próprio texto.
function dataDo(dhFatoGerador: string): string {
  const data = dhFatoGerador.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) {
    throw new Error('dhFatoGerador fora do formato ISO com data');
  }
  return data;
}

// Valor copiado da resposta: string fica igual ("42.20"). Nunca passa por float.
function texto(valor: unknown): string | undefined {
  if (typeof valor === 'string') return valor;
  if (typeof valor === 'number') return String(valor);
  return undefined;
}

function memoria(textos: Array<string | undefined>): string | undefined {
  const distintos = [...new Set(textos.filter((t): t is string => !!t))];
  return distintos.length > 0 ? distintos.join('\n') : undefined;
}
