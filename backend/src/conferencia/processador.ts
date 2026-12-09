// Regras puras do processamento de um documento: planejar (o que enviar) e consolidar (o que gravar).
// Sem banco e sem I/O: quem orquestra as transações é o conferencia.service.ts.
import { Prisma } from '@prisma/client';
import type {
  CodigoAvisoClassificacao,
  ItemRtc,
  OperacaoRtc,
  ResultadoItemRtc,
} from '../integracao-rtc';
import { comparar, diferencaDe, ehDecimal } from './comparador';
import { montarItens, tpDocDe, type DadosSimples } from './mapeador-operacao';
import type {
  DocumentoExtraido,
  GrupoNota,
  ItemExtraido,
} from './importador/tipos';

export type Pendencia =
  'CLIENTE_NAO_CADASTRADO' | 'CRT_NAO_SUPORTADO' | 'NOTA_DE_ENTRADA';

export type DadosCliente = DadosSimples & { crt: number };

export type ItemPersistido = {
  numero: number;
  ncm: string | null;
  nbs: string | null;
  cst: string;
  cClassTrib: string;
  baseCalculo: string;
  vCbsNota: string | null;
  vCbsCalculado: string | null;
  vIbsNota: string | null;
  vIbsCalculado: string | null;
  vIsNota: string | null;
  vIsCalculado: string | null;
  diferenca: string | null;
  estado: 'ok' | 'divergente' | 'simulado' | 'erro';
  memoriaCalculo: string | null;
  erroCodigo: string | null;
  erroDescricao: string | null;
  avisos: CodigoAvisoClassificacao[];
};

// Avisos de classificação por número de item. Ausente = sem aviso.
export type AvisosPorItem = Record<number, CodigoAvisoClassificacao[]>;

export type Plano =
  | { tipo: 'pendente'; pendencia: Pendencia }
  | {
      tipo: 'calcular';
      operacao?: OperacaoRtc;
      enviados: ItemRtc[];
      semEnvio: ItemPersistido[];
    };

const DADOS_INSUFICIENTES = 'DADOS_INSUFICIENTES';
// Valor de base quando o item não traz base: a coluna é NOT NULL, então grava zero e o erro explica.
const BASE_AUSENTE = '0';

function itemVazio(
  item: Pick<
    ItemExtraido,
    'numero' | 'ncm' | 'nbs' | 'cst' | 'cClassTrib' | 'baseCalculo'
  >,
): ItemPersistido {
  return {
    numero: item.numero,
    ncm: item.ncm ?? null,
    nbs: item.nbs ?? null,
    cst: item.cst ?? '',
    cClassTrib: item.cClassTrib ?? '',
    baseCalculo: item.baseCalculo ?? BASE_AUSENTE,
    vCbsNota: null,
    vCbsCalculado: null,
    vIbsNota: null,
    vIbsCalculado: null,
    vIsNota: null,
    vIsCalculado: null,
    diferenca: null,
    estado: 'erro',
    memoriaCalculo: null,
    erroCodigo: null,
    erroDescricao: null,
    avisos: [],
  };
}

export function planejar(
  docId: string,
  doc: DocumentoExtraido,
  cliente: DadosCliente | undefined,
): Plano {
  if (doc.tpNF === 0) return { tipo: 'pendente', pendencia: 'NOTA_DE_ENTRADA' };
  if (!cliente)
    return { tipo: 'pendente', pendencia: 'CLIENTE_NAO_CADASTRADO' };

  const crt = doc.crt ?? cliente.crt;
  if (crt !== 1 && crt !== 3) {
    return { tipo: 'pendente', pendencia: 'CRT_NAO_SUPORTADO' };
  }

  const simples: DadosSimples | undefined =
    crt === 1
      ? {
          cAtivSN: cliente.cAtivSN,
          pIBSSN: cliente.pIBSSN,
          pCBSSN: cliente.pCBSSN,
        }
      : undefined;
  // NFS-e sem os valores da base (vServ) não tem como calcular a base de IBS/CBS.
  const { enviaveis, recusados } =
    doc.tipo === 'NFSE' && !doc.baseNfse
      ? { enviaveis: [], recusados: doc.itens }
      : montarItens(doc.itens, crt, simples);
  const semEnvio = recusados.map((item) => ({
    ...itemVazio(item),
    estado: 'erro' as const,
    erroCodigo: DADOS_INSUFICIENTES,
    erroDescricao: 'Dados insuficientes para o cálculo deste item',
  }));

  if (enviaveis.length === 0) {
    return { tipo: 'calcular', enviados: [], semEnvio };
  }
  const operacao: OperacaoRtc = {
    id: docId,
    dhFatoGerador: doc.dhFatoGerador,
    uf: doc.uf,
    codigoUf: doc.codigoUf,
    municipio: doc.municipio,
    crt,
    tpDoc: tpDocDe(doc),
    baseNfse: doc.baseNfse,
    itens: enviaveis,
  };
  return { tipo: 'calcular', operacao, enviados: enviaveis, semEnvio };
}

type Par = { nota: string | undefined; calc: string | undefined };

// Valor da calculadora fora do formato decimal vira nulo, nunca vai para o banco.
const valorOuNulo = (v: string | undefined): string | null =>
  ehDecimal(v) ? v : null;

export function consolidarItens(
  enviados: ItemRtc[],
  resultados: ResultadoItemRtc[],
  grupos: Record<number, GrupoNota> | undefined,
  avisos: AvisosPorItem = {},
): ItemPersistido[] {
  return enviados.map((item) => {
    // Aviso não entra na decisão de estado: só vai junto do item.
    const base = { ...itemVazio(item), avisos: avisos[item.numero] ?? [] };
    const r = resultados.find((x) => x.numero === item.numero);
    if (!r) {
      return {
        ...base,
        erroCodigo: 'ITEM_AUSENTE',
        erroDescricao: 'Calculadora não devolveu o item',
      };
    }
    if (r.estado === 'ERRO') {
      return {
        ...base,
        estado: 'erro',
        erroCodigo: r.erro?.codigo ?? 'ERRO',
        erroDescricao: r.erro?.descricao ?? null,
      };
    }

    const grupo = grupos?.[item.numero];
    const pares: Par[] = [
      { nota: grupo?.vCbs, calc: r.vCbs },
      { nota: grupo?.vIbs, calc: r.vIbs },
    ];
    // vIs só entra se a nota trouxer IS para o item.
    if (grupo?.vIs !== undefined) pares.push({ nota: grupo.vIs, calc: r.vIs });

    const comparacoes = pares.map((p) => comparar(p.nota, p.calc));
    const comparaveis = comparacoes.filter((c) => c.estado !== 'simulado');
    let estado: ItemPersistido['estado'] = 'simulado';
    if (grupo) {
      if (comparacoes.some((c) => c.estado === 'divergente'))
        estado = 'divergente';
      else if (comparaveis.length > 0) estado = 'ok';
    }

    // Diferença do item: a de maior valor absoluto entre os pares comparados, com sinal.
    let maior: Prisma.Decimal | undefined;
    for (const p of pares) {
      const d = diferencaDe(p.nota, p.calc);
      if (d && (!maior || d.abs().gt(maior.abs()))) maior = d;
    }

    return {
      ...base,
      baseCalculo: valorOuNulo(r.baseCalculo) ?? base.baseCalculo,
      vCbsNota: valorOuNulo(grupo?.vCbs),
      vCbsCalculado: valorOuNulo(r.vCbs),
      vIbsNota: valorOuNulo(grupo?.vIbs),
      vIbsCalculado: valorOuNulo(r.vIbs),
      vIsNota: valorOuNulo(grupo?.vIs),
      vIsCalculado: valorOuNulo(r.vIs),
      diferenca: maior ? maior.toFixed() : null,
      estado,
      memoriaCalculo: r.memoriaCalculo ?? null,
    };
  });
}
