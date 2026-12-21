import { validarDps } from '../../dominio/dps';
import type { DadosDps } from '../../dominio/dps';
import type { MontadorDps } from '../../dominio/portas/montador-dps';
import { montarIdDps } from '../../dominio/valores/id-dps';
import { NumeroDps, Serie } from '../../dominio/valores/numero-dps';

const NAMESPACE_NFSE = 'http://www.sped.fazenda.gov.br/nfse';
const VERSAO_LEIAUTE = '1.02';
const VERSAO_APLICATIVO = 'praxis.contab-1';
const TP_EMIT_PRESTADOR = '1';
const FIN_NFSE_REGULAR = '0';
const IND_DEST_PROPRIO_TOMADOR = '0';
const REG_ESP_TRIB_NENHUM = '0';
const TRIB_ISSQN_TRIBUTAVEL = '1';
const TP_RET_ISSQN_NAO_RETIDO = '1';
const IND_TOT_TRIB_NAO_INFORMADO = '0';
const AMBIENTE_CODIGO = { PRODUCAO: '1', PRODUCAO_RESTRITA: '2' } as const;
const OP_SIMPLES_CODIGO = { MEI: '2', SN: '3' } as const;
const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

type Prestador = DadosDps['prestador'];
type Tomador = NonNullable<DadosDps['tomador']>;
type Endereco = NonNullable<Tomador['endereco']>;
type Servico = DadosDps['servico'];

export class MontadorDpsNacional implements MontadorDps {
  montar(dados: DadosDps): string {
    validarDps(dados);
    return `<DPS xmlns="${NAMESPACE_NFSE}" versao="${VERSAO_LEIAUTE}"><infDPS Id="${idDps(dados)}">${infDps(dados)}</infDPS></DPS>`;
  }
}

function idDps(d: DadosDps): string {
  return montarIdDps({
    municipio: d.prestador.municipio,
    cnpj: d.prestador.cnpj,
    serie: Serie.de(d.serie),
    numero: NumeroDps.de(d.numero),
  });
}

function infDps(d: DadosDps): string {
  return [
    campo('tpAmb', AMBIENTE_CODIGO[d.ambiente]),
    campo('dhEmi', d.emitidaEm),
    campo('verAplic', VERSAO_APLICATIVO),
    campo('serie', d.serie),
    campo('nDPS', String(d.numero)),
    campo('dCompet', d.competencia),
    campo('tpEmit', TP_EMIT_PRESTADOR),
    campo('finNFSe', FIN_NFSE_REGULAR),
    campo('cLocEmi', String(d.prestador.municipio)),
    prestador(d.prestador),
    tomador(d.tomador),
    campo('indDest', IND_DEST_PROPRIO_TOMADOR),
    servico(d.servico, d.prestador.municipio),
    valores(d.servico.valor),
  ].join('');
}

function campo(nome: string, valor: string): string {
  return `<${nome}>${escaparXml(valor)}</${nome}>`;
}

function facultativo(nome: string, valor: string | undefined): string {
  return valor === undefined ? '' : campo(nome, valor);
}

function escaparXml(texto: string): string {
  return texto.replace(/[&<>"']/g, (caractere) => ESCAPES[caractere]);
}

function prestador(p: Prestador): string {
  return `<prest>${campo('CNPJ', p.cnpj)}${facultativo('IM', p.inscricaoMunicipal)}<regTrib>${campo('opSimpNac', OP_SIMPLES_CODIGO[p.simples])}${campo('regEspTrib', REG_ESP_TRIB_NENHUM)}</regTrib></prest>`;
}

function tomador(t: Tomador | undefined): string {
  if (t === undefined) return '';
  return `<toma>${documento(t.documento)}${campo('xNome', t.nome)}${endereco(t.endereco)}</toma>`;
}

function documento(numero: string): string {
  return numero.length === 14 ? campo('CNPJ', numero) : campo('CPF', numero);
}

function endereco(e: Endereco | undefined): string {
  if (e === undefined) return '';
  return `<end><endNac>${campo('cMun', String(e.municipio))}${campo('CEP', e.cep)}</endNac>${campo('xLgr', e.logradouro)}${campo('nro', e.numero)}${campo('xBairro', e.bairro)}</end>`;
}

function servico(s: Servico, municipio: number): string {
  return `<serv><locPrest>${campo('cLocPrestacao', String(municipio))}</locPrest><cServ>${campo('cTribNac', s.codigoNacional)}${facultativo('cTribMun', s.codigoMunicipal)}${facultativo('cNBS', s.nbs)}${campo('xDescServ', s.descricao)}</cServ></serv>`;
}

function valores(valor: string): string {
  return `<valores><vServPrest>${campo('vServ', formatarValor(valor))}</vServPrest><trib><tribMun>${campo('tribISSQN', TRIB_ISSQN_TRIBUTAVEL)}${campo('tpRetISSQN', TP_RET_ISSQN_NAO_RETIDO)}</tribMun><tribFed/><totTrib>${campo('indTotTrib', IND_TOT_TRIB_NAO_INFORMADO)}</totTrib></trib></valores>`;
}

function formatarValor(valor: string): string {
  const [inteiro, centavos = ''] = valor.split('.');
  return `${inteiro}.${centavos.padEnd(2, '0')}`;
}
