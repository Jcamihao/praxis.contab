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
});
