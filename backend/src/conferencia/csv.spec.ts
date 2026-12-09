import { toCsv } from './csv';

describe('CSV', () => {
  it('escapa separadores e aspas, usa BOM e vírgula decimal e protege fórmulas', () => {
    const csv = toCsv([
      {
        documento: '="arquivo;1"',
        item: 1,
        ncmNbs: '01',
        cst: '000',
        cClassTrib: '000001',
        base: '10.25',
        estado: 'ok',
      },
    ]);
    expect(csv.startsWith('\ufeffdocumento;')).toBe(true);
    expect(csv).toContain('"\'=""arquivo;1""";1;01;000;000001;10,25');
  });

  it('usa as colunas do plano, escapa quebra de linha e neutraliza + - @ e espaço antes de =', () => {
    const linha = (documento: string) =>
      toCsv([
        {
          documento,
          item: 1,
          ncmNbs: '',
          cst: '000',
          cClassTrib: '000001',
          base: '1.00',
          estado: 'ok',
        },
      ]).split('\r\n');
    expect(linha('a')[0]).toBe(
      '\ufeffdocumento;item;ncm_nbs;cst;cclasstrib;base;vcbs_nota;vcbs_calculado;vibs_nota;vibs_calculado;estado;erro',
    );
    expect(linha('+1+1')[1]).toMatch(/^'\+1\+1;/);
    expect(linha('@SUM(A1)')[1]).toMatch(/^'@SUM/);
    expect(linha('-2+3')[1]).toMatch(/^'-2\+3;/);
    expect(linha(' =1+1')[1]).toMatch(/^' =1\+1;/);
    expect(linha('a\nb')[1]).toBe('"a\nb";1;;000;000001;1,00;;;;;ok;');
  });
});
