// Extração da NFS-e padrão nacional a partir do nó NFSe (nfse/nota.xsd e originais/tiposComplexos_v1.01.xsd).
//   NFSe/infNFSe/@Id (TSIdNFSe: NFS + 50 dígitos), infNFSe/{cLocIncid, emit/{CNPJ,enderNac/UF}},
//   infNFSe/IBSCBS/valores/vBC, infNFSe/DPS/infDPS/{dhEmi, cLocEmi, serv/cServ/cNBS,
//   valores/vServPrest/vServ, IBSCBS/valores/trib/gIBSCBS/{CST,cClassTrib}}.
// NFS-e nacional não tem CRT, tpNF nem NCM. O item é único (numero 1).
import {
  CCLASS_TRIB,
  CST,
  DATA_HORA_UTC,
  DECIMAL_15_2,
  MUNICIPIO,
  NBS,
  UF,
  cnpjDoEmitente,
  objeto,
  objetoObrigatorio,
  textoCom,
  textoObrigatorioCom,
  No,
} from './campos';
import { DocumentoExtraido, ItemExtraido } from './tipos';

const CHAVE_NFSE = /^NFS\d{50}$/;

export function extrairNfseNacional(nfse: unknown): DocumentoExtraido {
  const infNFSe = objetoObrigatorio(nfse, 'infNFSe');

  const chaveAcesso = textoObrigatorioCom(infNFSe, '@_Id', CHAVE_NFSE);

  const emit = objetoObrigatorio(infNFSe, 'emit');
  const emitenteCnpj = cnpjDoEmitente(emit);
  const uf = textoObrigatorioCom(objetoObrigatorio(emit, 'enderNac'), 'UF', UF);

  const infDPS = objetoObrigatorio(objetoObrigatorio(infNFSe, 'DPS'), 'infDPS');
  // Município de incidência (cLocIncid) quando a nota traz; senão, município de emissão da DPS.
  const municipioTexto =
    textoCom(infNFSe, 'cLocIncid', MUNICIPIO) ??
    textoObrigatorioCom(infDPS, 'cLocEmi', MUNICIPIO);
  const dhFatoGerador = textoObrigatorioCom(infDPS, 'dhEmi', DATA_HORA_UTC);

  const item = extrairItem(infNFSe, infDPS);

  return {
    tipo: 'NFSE',
    modelo: 'NFSE',
    chaveAcesso,
    emitenteCnpj,
    uf,
    codigoUf: Number(municipioTexto.slice(0, 2)),
    municipio: Number(municipioTexto),
    dhFatoGerador,
    itens: [item],
    baseNfse: extrairBase(infNFSe, infDPS),
  };
}

function extrairItem(infNFSe: No, infDPS: No): ItemExtraido {
  const serv = objeto(infDPS, 'serv');
  const cServ = objeto(serv, 'cServ');

  // Base: vBC do grupo IBS/CBS da nota; se não houver, o valor do serviço (vServ), com origem 'vProd'
  // (nome do enum fixado pelo ruling; para NFS-e significa valor bruto do item).
  const vBC = textoCom(
    objeto(objeto(infNFSe, 'IBSCBS'), 'valores'),
    'vBC',
    DECIMAL_15_2,
  );
  const vServ = textoObrigatorioCom(
    objeto(objeto(infDPS, 'valores'), 'vServPrest'),
    'vServ',
    DECIMAL_15_2,
  );

  const gIBSCBS = objeto(objeto(objeto(infDPS, 'IBSCBS'), 'valores'), 'trib');
  const grupo = objeto(gIBSCBS, 'gIBSCBS');

  return {
    numero: 1,
    nbs: textoCom(cServ, 'cNBS', NBS),
    cst: textoCom(grupo, 'CST', CST),
    cClassTrib: textoCom(grupo, 'cClassTrib', CCLASS_TRIB),
    baseCalculo: vBC ?? vServ,
    baseOrigem: vBC !== undefined ? 'vBC' : 'vProd',
  };
}

function extrairBase(infNFSe: No, infDPS: No) {
  const valoresDps = objeto(infDPS, 'valores');
  const valoresNota = objeto(infNFSe, 'valores');
  const valoresIbs = objeto(objeto(infNFSe, 'IBSCBS'), 'valores');
  const tribFed = objeto(objeto(valoresDps, 'trib'), 'tribFed');
  const pisCofins = objeto(tribFed, 'piscofins');
  return {
    valorServico: textoObrigatorioCom(
      objeto(valoresDps, 'vServPrest'),
      'vServ',
      DECIMAL_15_2,
    ),
    descontoIncondicional: textoCom(
      objeto(valoresDps, 'vDescCondIncond'),
      'vDescIncond',
      DECIMAL_15_2,
    ),
    vCalcReeRepRes: textoCom(valoresIbs, 'vCalcReeRepRes', DECIMAL_15_2),
    iss: textoCom(valoresNota, 'vISSQN', DECIMAL_15_2),
    pis: textoCom(pisCofins, 'vPis', DECIMAL_15_2),
    cofins: textoCom(pisCofins, 'vCofins', DECIMAL_15_2),
  };
}
