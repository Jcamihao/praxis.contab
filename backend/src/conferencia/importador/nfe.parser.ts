// Extração da NF-e (modelos 55 e 65, só saída) a partir do nó NFe.
// Caminhos conferidos em nfe/nota.xsd, nfe/originais/leiauteNFe_v4.00.xsd e DFeTiposBasicos_v1.00.xsd:
//   NFe/infNFe/@Id, ide/{mod,cUF,cMunFG,dhEmi,tpNF}, emit/{CNPJ,CRT,enderEmit/UF},
//   det/@nItem, det/prod/{NCM,qCom,uCom,vProd}, det/imposto/IS/vIS,
//   det/imposto/IBSCBS/{CST,cClassTrib,gIBSCBS/{vBC,vIBS,gCBS/vCBS}}.
import {
  CCLASS_TRIB,
  CODIGO_UF,
  CST,
  DATA_HORA_UTC,
  DECIMAL_13_2,
  MUNICIPIO,
  NCM,
  QUANTIDADE,
  UF,
  UNIDADE,
  cnpjDoEmitente,
  ehObjeto,
  filhos,
  invalido,
  objeto,
  objetoObrigatorio,
  textoCom,
  textoObrigatorio,
  textoObrigatorioCom,
  tipoNaoSuportado,
  No,
} from './campos';
import { DocumentoExtraido, GrupoNota, ItemExtraido } from './tipos';

const CHAVE_NFE = /^NFe(\d{44})$/;
const MODELOS_ACEITOS = ['55', '65'];

export function extrairNfe(nfe: unknown): DocumentoExtraido {
  const infNFe = objetoObrigatorio(nfe, 'infNFe');

  const idMatch = CHAVE_NFE.exec(textoObrigatorio(infNFe, '@_Id'));
  if (!idMatch) invalido();
  const chaveAcesso = idMatch[1];

  const ide = objetoObrigatorio(infNFe, 'ide');
  const modelo = textoObrigatorio(ide, 'mod');
  if (!MODELOS_ACEITOS.includes(modelo)) tipoNaoSuportado();
  // Só nota de saída: o cliente é o emitente. Entrada (tpNF 0) fica de fora.
  if (textoObrigatorioCom(ide, 'tpNF', /^[01]$/) === '0') tipoNaoSuportado();

  const emit = objetoObrigatorio(infNFe, 'emit');
  const emitenteCnpj = cnpjDoEmitente(emit);
  // CRT 4 (MEI) é válido no XSD, mas o contrato do importador só tem 1, 2 e 3: fica de fora.
  const crtTexto = textoObrigatorioCom(emit, 'CRT', /^[1234]$/);
  if (crtTexto === '4') tipoNaoSuportado();
  const crt = Number(crtTexto) as 1 | 2 | 3;
  const uf = textoObrigatorioCom(
    objetoObrigatorio(emit, 'enderEmit'),
    'UF',
    UF,
  );

  const codigoUf = Number(textoObrigatorioCom(ide, 'cUF', CODIGO_UF));
  const municipio = Number(textoObrigatorioCom(ide, 'cMunFG', MUNICIPIO));
  const dhFatoGerador = textoObrigatorioCom(ide, 'dhEmi', DATA_HORA_UTC);

  const grupos: Record<number, GrupoNota> = {};
  const itens = extrairItens(infNFe, grupos);

  const doc: DocumentoExtraido = {
    tipo: 'NFE',
    modelo: modelo as '55' | '65',
    chaveAcesso,
    emitenteCnpj,
    crt,
    tpNF: 1,
    uf,
    codigoUf,
    municipio,
    dhFatoGerador,
    itens,
  };
  if (Object.keys(grupos).length > 0) doc.gruposNota = grupos;
  return doc;
}

function extrairItens(
  infNFe: No,
  grupos: Record<number, GrupoNota>,
): ItemExtraido[] {
  const dets = filhos(infNFe, 'det');
  if (dets.length === 0) invalido();

  const numerosVistos = new Set<number>();
  return dets.map((det) => {
    if (!ehObjeto(det)) invalido();
    const numero = Number(
      textoObrigatorioCom(det, '@_nItem', /^[1-9]\d{0,3}$/),
    );
    if (numerosVistos.has(numero)) invalido();
    numerosVistos.add(numero);

    const prod = objetoObrigatorio(det, 'prod');
    const imposto = objeto(det, 'imposto');
    const ibs = objeto(imposto, 'IBSCBS');
    const gIBS = objeto(ibs, 'gIBSCBS');

    const vBC = textoCom(gIBS, 'vBC', DECIMAL_13_2);
    const vProd = textoObrigatorioCom(prod, 'vProd', DECIMAL_13_2);

    const item: ItemExtraido = {
      numero,
      ncm: textoCom(prod, 'NCM', NCM),
      cst: textoCom(ibs, 'CST', CST),
      cClassTrib: textoCom(ibs, 'cClassTrib', CCLASS_TRIB),
      baseCalculo: vBC ?? vProd,
      baseOrigem: vBC !== undefined ? 'vBC' : 'vProd',
      quantidade: textoCom(prod, 'qCom', QUANTIDADE),
      unidade: textoCom(prod, 'uCom', UNIDADE),
    };

    const vCbs = textoCom(objeto(gIBS, 'gCBS'), 'vCBS', DECIMAL_13_2);
    const vIbs = textoCom(gIBS, 'vIBS', DECIMAL_13_2);
    const vIs = textoCom(objeto(imposto, 'IS'), 'vIS', DECIMAL_13_2);
    if (vCbs !== undefined || vIbs !== undefined || vIs !== undefined) {
      const grupo: GrupoNota = {};
      if (vCbs !== undefined) grupo.vCbs = vCbs;
      if (vIbs !== undefined) grupo.vIbs = vIbs;
      if (vIs !== undefined) grupo.vIs = vIs;
      grupos[numero] = grupo;
    }
    return item;
  });
}
