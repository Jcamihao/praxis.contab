// Monta a operação da calculadora a partir do documento extraído e do cadastro do cliente.
// Item que falta dado obrigatório não é enviado: quem chama o transforma em erro DADOS_INSUFICIENTES.
import { Prisma } from '@prisma/client';
import type { ItemRtc } from '../integracao-rtc';
import type { DocumentoExtraido, ItemExtraido } from './importador/tipos';

// Entradas do Simples Nacional (CRT 1) vêm do cadastro do cliente (decisão do dono, 2026-11-29).
export type DadosSimples = {
  cAtivSN: string | null;
  pIBSSN: Prisma.Decimal | null;
  pCBSSN: Prisma.Decimal | null;
};

// tpDoc da calculadora: modelo da NF-e (55 ou 65); NFS-e nacional usa 91 (TPDF_TIPO da calculadora do Simples).
export function tpDocDe(doc: DocumentoExtraido): string {
  return doc.tipo === 'NFSE' ? '91' : doc.modelo;
}

export function enviavel(item: ItemExtraido): boolean {
  return !!item.cst && !!item.cClassTrib && !!item.baseCalculo;
}

function simplesCompleto(simples: DadosSimples | undefined): simples is {
  cAtivSN: string;
  pIBSSN: Prisma.Decimal;
  pCBSSN: Prisma.Decimal;
} {
  return (
    !!simples?.cAtivSN && simples.pIBSSN !== null && simples.pCBSSN !== null
  );
}

export function montarItens(
  itens: ItemExtraido[],
  crt: 1 | 3,
  simples: DadosSimples | undefined,
): { enviaveis: ItemRtc[]; recusados: ItemExtraido[] } {
  const enviaveis: ItemRtc[] = [];
  const recusados: ItemExtraido[] = [];
  const simplesOk = crt !== 1 || simplesCompleto(simples);

  for (const item of itens) {
    if (!enviavel(item) || !simplesOk) {
      recusados.push(item);
      continue;
    }
    const base: ItemRtc = {
      numero: item.numero,
      ncm: item.ncm,
      nbs: item.nbs,
      cst: item.cst as string,
      cClassTrib: item.cClassTrib as string,
      baseCalculo: item.baseCalculo as string,
      quantidade: item.quantidade,
      unidade: item.unidade,
    };
    if (crt === 1 && simplesCompleto(simples)) {
      base.cAtivSN = simples.cAtivSN;
      base.pIBSSN = simples.pIBSSN.toFixed(4);
      base.pCBSSN = simples.pCBSSN.toFixed(4);
    }
    enviaveis.push(base);
  }
  return { enviaveis, recusados };
}
