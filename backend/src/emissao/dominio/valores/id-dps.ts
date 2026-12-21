import type { NumeroDps, Serie } from './numero-dps';

const TIPO_DPS = 'DPS';
const TIPO_INSCRICAO_CNPJ = '2';

export type DadosIdDps = {
  municipio: number;
  cnpj: string;
  serie: Serie;
  numero: NumeroDps;
};

// Id da infDPS: 45 caracteres. Serie com 5 digitos, numero com 15.
export function montarIdDps(dados: DadosIdDps): string {
  return [
    TIPO_DPS,
    String(dados.municipio),
    TIPO_INSCRICAO_CNPJ,
    dados.cnpj,
    dados.serie.valor.padStart(5, '0'),
    String(dados.numero.valor).padStart(15, '0'),
  ].join('');
}
