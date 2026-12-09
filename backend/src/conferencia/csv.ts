export interface LinhaConferencia {
  documento: string;
  item: number;
  ncmNbs: string;
  cst: string;
  cClassTrib: string;
  base: string;
  vCbsNota?: string | null;
  vCbsCalculado?: string | null;
  vIbsNota?: string | null;
  vIbsCalculado?: string | null;
  estado: string;
  erro?: string | null;
}

const decimal = (valor: string | null | undefined) =>
  (valor ?? '').replace('.', ',');
// Protege consumidores de planilhas contra fórmulas em campos vindos do usuário.
const campo = (valor: string | number): string => {
  let texto = String(valor);
  if (/^[\s]*[=+\-@\t\r]/.test(texto) && !/^-\d+(?:,\d+)?$/.test(texto))
    texto = `'${texto}`;
  return /[;"\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
};
export function toCsv(itens: LinhaConferencia[]): string {
  const linhas = itens.map((i) =>
    [
      i.documento,
      i.item,
      i.ncmNbs,
      i.cst,
      i.cClassTrib,
      decimal(i.base),
      decimal(i.vCbsNota),
      decimal(i.vCbsCalculado),
      decimal(i.vIbsNota),
      decimal(i.vIbsCalculado),
      i.estado,
      i.erro ?? '',
    ]
      .map(campo)
      .join(';'),
  );
  return (
    '\ufeff' +
    [
      'documento;item;ncm_nbs;cst;cclasstrib;base;vcbs_nota;vcbs_calculado;vibs_nota;vibs_calculado;estado;erro',
      ...linhas,
    ].join('\r\n')
  );
}
