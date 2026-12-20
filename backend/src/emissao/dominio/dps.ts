import { ErroDominio } from './erros';

export type DadosDps = {
  prestador: {
    cnpj: string;
    municipio: number;
    inscricaoMunicipal?: string;
    simples: 'MEI' | 'SN';
  };
  tomador?: {
    documento: string;
    nome: string;
    endereco?: {
      municipio: number;
      cep: string;
      logradouro: string;
      numero: string;
      bairro: string;
    };
  };
  servico: {
    codigoNacional: string;
    codigoMunicipal?: string;
    descricao: string;
    valor: string;
    nbs?: string;
  };
  competencia: string;
  emitidaEm: string;
  serie: string;
  numero: number;
  ambiente: 'PRODUCAO_RESTRITA' | 'PRODUCAO';
};

export class DpsInvalida extends ErroDominio {
  readonly codigo = 'DPS_INVALIDA';

  constructor(readonly motivos: string[]) {
    super(`DPS inválida: ${motivos.join('; ')}`);
  }
}

type Regra = {
  campo: string;
  valor: string | number | undefined;
  obrigatorio: boolean;
  aceita: (texto: string) => boolean;
};

type Tomador = NonNullable<DadosDps['tomador']>;
type EnderecoTomador = NonNullable<Tomador['endereco']>;

const SIMPLES = ['MEI', 'SN'];
const AMBIENTES = ['PRODUCAO_RESTRITA', 'PRODUCAO'];
const VALOR = /^(0|[1-9]\d{0,14})(\.\d{1,2})?$/;
// Caracteres proibidos no XML 1.0 (tab, lf e cr sao permitidos).
// eslint-disable-next-line no-control-regex
const CONTROLE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;
const DATA_HORA_ISO =
  /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d([-+](0\d|10|11):00|\+12:00)$/;

export function validarDps(dados: DadosDps): void {
  const motivos = [
    ...regrasPrestador(dados.prestador ?? {}),
    ...regrasTomador(dados.tomador),
    ...regrasServico(dados.servico ?? {}),
    ...regrasIdentificacao(dados),
  ].flatMap(motivoDe);

  if (motivos.length > 0) throw new DpsInvalida(motivos);
}

function motivoDe({ campo, valor, obrigatorio, aceita }: Regra): string[] {
  if (valor === undefined || valor === '') {
    return obrigatorio ? [`${campo}: ausente`] : [];
  }
  return aceita(String(valor)) ? [] : [`${campo}: invalido`];
}

function requerido(
  campo: string,
  valor: string | number | undefined,
  aceita: (texto: string) => boolean,
): Regra {
  return { campo, valor, obrigatorio: true, aceita };
}

function facultativo(
  campo: string,
  valor: string | number | undefined,
  aceita: (texto: string) => boolean,
): Regra {
  return { campo, valor, obrigatorio: false, aceita };
}

function apenas(padrao: RegExp): (texto: string) => boolean {
  return (texto) => padrao.test(texto);
}

function entre(min: number, max: number): (texto: string) => boolean {
  return (texto) => [...texto].length >= min && [...texto].length <= max;
}

function regrasPrestador(p: Partial<DadosDps['prestador']>): Regra[] {
  return [
    requerido('prestador.cnpj', p.cnpj, apenas(/^\d{14}$/)),
    requerido('prestador.municipio', p.municipio, apenas(/^\d{7}$/)),
    facultativo(
      'prestador.inscricaoMunicipal',
      p.inscricaoMunicipal,
      entre(1, 15),
    ),
    requerido('prestador.simples', p.simples, (texto) =>
      SIMPLES.includes(texto),
    ),
  ];
}

function regrasTomador(tomador: Tomador | undefined): Regra[] {
  if (tomador === undefined) return [];
  return [
    requerido(
      'tomador.documento',
      tomador.documento,
      apenas(/^(\d{11}|\d{14})$/),
    ),
    requerido('tomador.nome', tomador.nome, entre(1, 300)),
    ...regrasEndereco(tomador.endereco),
  ];
}

function regrasEndereco(endereco: EnderecoTomador | undefined): Regra[] {
  if (endereco === undefined) return [];
  return [
    requerido(
      'tomador.endereco.municipio',
      endereco.municipio,
      apenas(/^\d{7}$/),
    ),
    requerido('tomador.endereco.cep', endereco.cep, apenas(/^\d{8}$/)),
    requerido(
      'tomador.endereco.logradouro',
      endereco.logradouro,
      entre(1, 255),
    ),
    requerido('tomador.endereco.numero', endereco.numero, entre(1, 60)),
    requerido('tomador.endereco.bairro', endereco.bairro, entre(1, 60)),
  ];
}

function regrasServico(s: Partial<DadosDps['servico']>): Regra[] {
  return [
    requerido('servico.codigoNacional', s.codigoNacional, apenas(/^\d{6}$/)),
    facultativo(
      'servico.codigoMunicipal',
      s.codigoMunicipal,
      apenas(/^\d{3}$/),
    ),
    facultativo('servico.nbs', s.nbs, apenas(/^\d{9}$/)),
    requerido('servico.descricao', s.descricao, descricaoValida),
    requerido('servico.valor', s.valor, valorPositivo),
  ];
}

function descricaoValida(texto: string): boolean {
  return texto.trim() !== '' && entre(1, 2000)(texto) && !CONTROLE.test(texto);
}

function valorPositivo(texto: string): boolean {
  return VALOR.test(texto) && /[1-9]/.test(texto);
}

function regrasIdentificacao(d: DadosDps): Regra[] {
  return [
    requerido('competencia', d.competencia, ehDataIso),
    requerido('emitidaEm', d.emitidaEm, ehDataHoraIso),
    requerido('serie', d.serie, apenas(/^(\d{1,4}|[0-8]\d{4})$/)),
    requerido('numero', d.numero, apenas(/^[1-9]\d{0,14}$/)),
    requerido('ambiente', d.ambiente, (texto) => AMBIENTES.includes(texto)),
  ];
}

function ehDataIso(texto: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const data = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(data.getTime()) && data.toISOString().startsWith(texto);
}

function ehDataHoraIso(texto: string): boolean {
  const casa = DATA_HORA_ISO.exec(texto);
  return casa !== null && ehDataIso(casa[1]);
}
