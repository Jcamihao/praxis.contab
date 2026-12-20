import { backoff, corpoCanonico, type DadosNota } from './pedido';

const AGORA = new Date('2026-12-20T13:00:00Z');
const MIN_30_S = 30_000;
const UMA_HORA = 3_600_000;

const DADOS_ORDEM_A: DadosNota = {
  competencia: '2026-12-20',
  prestador: { cnpj: '11111111000111', municipio: 4113700, simples: 'MEI' },
  servico: { codigoNacional: '010101', descricao: 'x', valor: '10.00' },
};

const DADOS_ORDEM_B: DadosNota = {
  servico: { valor: '10.00', descricao: 'x', codigoNacional: '010101' },
  prestador: { simples: 'MEI', municipio: 4113700, cnpj: '11111111000111' },
  competencia: '2026-12-20',
};

describe('corpoCanonico', () => {
  it('nao depende da ordem das chaves, em qualquer nivel', () => {
    expect(corpoCanonico(DADOS_ORDEM_A)).toBe(corpoCanonico(DADOS_ORDEM_B));
  });

  it('gera JSON sem espacos com as chaves ordenadas', () => {
    expect(corpoCanonico(DADOS_ORDEM_B)).toBe(
      '{"competencia":"2026-12-20","prestador":{"cnpj":"11111111000111","municipio":4113700,"simples":"MEI"},"servico":{"codigoNacional":"010101","descricao":"x","valor":"10.00"}}',
    );
  });

  it('muda quando um valor muda', () => {
    const outro: DadosNota = {
      ...DADOS_ORDEM_A,
      servico: { ...DADOS_ORDEM_A.servico, valor: '10.01' },
    };
    expect(corpoCanonico(outro)).not.toBe(corpoCanonico(DADOS_ORDEM_A));
  });
});

describe('backoff', () => {
  it('dobra a espera a cada tentativa a partir de 30 s', () => {
    expect(backoff(0, AGORA).getTime()).toBe(AGORA.getTime() + MIN_30_S);
    expect(backoff(1, AGORA).getTime()).toBe(AGORA.getTime() + 2 * MIN_30_S);
    expect(backoff(2, AGORA).getTime()).toBe(AGORA.getTime() + 4 * MIN_30_S);
  });

  it('tem teto de 1 hora', () => {
    expect(backoff(10, AGORA).getTime()).toBe(AGORA.getTime() + UMA_HORA);
    expect(backoff(500, AGORA).getTime()).toBe(AGORA.getTime() + UMA_HORA);
  });

  it('nunca diminui com mais tentativas', () => {
    for (let t = 1; t <= 40; t++) {
      expect(backoff(t, AGORA).getTime()).toBeGreaterThanOrEqual(
        backoff(t - 1, AGORA).getTime(),
      );
    }
  });

  it('nao altera o instante recebido', () => {
    const agora = new Date(AGORA.getTime());
    backoff(3, agora);
    expect(agora.getTime()).toBe(AGORA.getTime());
  });
});
