import { Prisma } from '@prisma/client';
import type { DocumentoExtraido } from './importador/tipos';
import { consolidarItens, planejar } from './processador';

const base: DocumentoExtraido = {
  tipo: 'NFE',
  modelo: '55',
  chaveAcesso: '43260311222333000181550010000000011000000011',
  emitenteCnpj: '11222333000181',
  crt: 3,
  tpNF: 1,
  uf: 'RS',
  codigoUf: 43,
  municipio: 4314902,
  dhFatoGerador: '2026-11-29T10:00:00-03:00',
  itens: [
    {
      numero: 1,
      cst: '200',
      cClassTrib: '200003',
      baseCalculo: '100.00',
      ncm: '10063021',
    },
  ],
  gruposNota: { 1: { vCbs: '8.80', vIbs: '0.10' } },
};

const cliente = {
  crt: 3,
  cAtivSN: null,
  pIBSSN: null,
  pCBSSN: null,
};

const simples = {
  crt: 1,
  cAtivSN: '1001',
  pIBSSN: new Prisma.Decimal('0.1000'),
  pCBSSN: new Prisma.Decimal('0.9000'),
};

describe('planejar', () => {
  it('nota de entrada (tpNF 0) fica pendente NOTA_DE_ENTRADA', () => {
    expect(planejar('doc-1', { ...base, tpNF: 0 }, cliente)).toEqual({
      tipo: 'pendente',
      pendencia: 'NOTA_DE_ENTRADA',
    });
  });

  it('sem cliente cadastrado fica pendente CLIENTE_NAO_CADASTRADO', () => {
    expect(planejar('doc-1', base, undefined)).toEqual({
      tipo: 'pendente',
      pendencia: 'CLIENTE_NAO_CADASTRADO',
    });
  });

  it('CRT 2 no cliente ou no documento fica pendente CRT_NAO_SUPORTADO', () => {
    expect(
      planejar('doc-1', { ...base, crt: undefined }, { ...cliente, crt: 2 }),
    ).toEqual({
      tipo: 'pendente',
      pendencia: 'CRT_NAO_SUPORTADO',
    });
    expect(planejar('doc-1', { ...base, crt: 2 }, cliente)).toEqual({
      tipo: 'pendente',
      pendencia: 'CRT_NAO_SUPORTADO',
    });
  });

  it('CRT do documento tem prioridade sobre o do cliente', () => {
    const plano = planejar('doc-1', { ...base, crt: 1 }, simples);
    expect(plano.tipo).toBe('calcular');
  });

  it('crt 3 vai para a calculadora com crt 3, tpDoc = modelo e id = id do documento', () => {
    const plano = planejar('doc-1', base, cliente);
    if (plano.tipo !== 'calcular') throw new Error('esperado calcular');
    expect(plano.operacao).toMatchObject({
      id: 'doc-1',
      crt: 3,
      tpDoc: '55',
      uf: 'RS',
      codigoUf: 43,
      municipio: 4314902,
    });
  });

  it('item sem cst não é enviado: vira erro DADOS_INSUFICIENTES, e sem itens enviáveis não há operação', () => {
    const doc = { ...base, itens: [{ ...base.itens[0], cst: undefined }] };
    const plano = planejar('doc-1', doc, cliente);
    if (plano.tipo !== 'calcular') throw new Error('esperado calcular');
    expect(plano.operacao).toBeUndefined();
    expect(plano.semEnvio).toEqual([
      expect.objectContaining({
        numero: 1,
        estado: 'erro',
        erroCodigo: 'DADOS_INSUFICIENTES',
      }),
    ]);
  });

  it('item sem cClassTrib ou sem baseCalculo também não é enviado', () => {
    const doc = {
      ...base,
      itens: [
        { ...base.itens[0], numero: 1, cClassTrib: undefined },
        { ...base.itens[0], numero: 2, baseCalculo: undefined },
      ],
    };
    const plano = planejar('doc-1', doc, cliente);
    if (plano.tipo !== 'calcular') throw new Error('esperado calcular');
    expect(plano.operacao).toBeUndefined();
    expect(plano.semEnvio.map((i) => i.numero)).toEqual([1, 2]);
  });

  it('item sem cst vai para semEnvio e o item válido segue na operação', () => {
    const doc = {
      ...base,
      itens: [
        { ...base.itens[0], numero: 1, cst: undefined },
        { ...base.itens[0], numero: 2 },
      ],
    };
    const plano = planejar('doc-1', doc, cliente);
    if (plano.tipo !== 'calcular') throw new Error('esperado calcular');
    expect(plano.operacao?.itens.map((i) => i.numero)).toEqual([2]);
    expect(plano.semEnvio.map((i) => i.numero)).toEqual([1]);
  });

  it('CRT 1 sem cAtivSN/pIBSSN/pCBSSN no cadastro: itens viram DADOS_INSUFICIENTES', () => {
    const plano = planejar('doc-1', { ...base, crt: 1 }, cliente);
    if (plano.tipo !== 'calcular') throw new Error('esperado calcular');
    expect(plano.operacao).toBeUndefined();
    expect(plano.semEnvio[0].erroCodigo).toBe('DADOS_INSUFICIENTES');
  });

  it('CRT 1 com cadastro completo: envia cAtivSN e alíquotas como string decimal', () => {
    const plano = planejar('doc-1', { ...base, crt: 1 }, simples);
    if (plano.tipo !== 'calcular') throw new Error('esperado calcular');
    expect(plano.operacao?.crt).toBe(1);
    expect(plano.operacao?.itens[0]).toMatchObject({
      numero: 1,
      cAtivSN: '1001',
      pIBSSN: '0.1000',
      pCBSSN: '0.9000',
    });
  });

  it('NFS-e com base: envia a base à calculadora; sem base: DADOS_INSUFICIENTES', () => {
    const baseNfse = { valorServico: '100.00', iss: '5.00' };
    const com = planejar(
      'doc-1',
      { ...base, tipo: 'NFSE', modelo: 'NFSE', baseNfse },
      cliente,
    );
    if (com.tipo !== 'calcular') throw new Error('esperado calcular');
    expect(com.operacao?.baseNfse).toEqual(baseNfse);

    const sem = planejar(
      'doc-1',
      { ...base, tipo: 'NFSE', modelo: 'NFSE' },
      cliente,
    );
    if (sem.tipo !== 'calcular') throw new Error('esperado calcular');
    expect(sem.operacao).toBeUndefined();
    expect(sem.semEnvio[0]).toMatchObject({
      estado: 'erro',
      erroCodigo: 'DADOS_INSUFICIENTES',
    });
  });
});

describe('consolidarItens', () => {
  const enviados = [
    { numero: 1, cst: '200', cClassTrib: '200003', baseCalculo: '100.00' },
  ];

  it('erro da calculadora marca só o item como erro, com código e descrição', () => {
    const itens = consolidarItens(
      enviados,
      [
        {
          numero: 1,
          estado: 'ERRO',
          erro: { codigo: 'REG-011', descricao: 'Alíquota inválida' },
        },
      ],
      undefined,
    );
    expect(itens[0]).toMatchObject({
      numero: 1,
      estado: 'erro',
      erroCodigo: 'REG-011',
      erroDescricao: 'Alíquota inválida',
      vCbsCalculado: null,
    });
  });

  it('diferença em um dos pares vira divergente com a maior diferença, com sinal', () => {
    const itens = consolidarItens(
      enviados,
      [
        {
          numero: 1,
          estado: 'SIMULADO',
          vCbs: '8.80',
          vIbs: '0.12',
          memoriaCalculo: 'memo',
        },
      ],
      { 1: { vCbs: '8.80', vIbs: '0.10' } },
    );
    expect(itens[0]).toMatchObject({
      estado: 'divergente',
      diferenca: '0.02',
      vIbsNota: '0.10',
      vIbsCalculado: '0.12',
      memoriaCalculo: 'memo',
    });
  });

  it('a maior diferença em valor absoluto vence, mesmo negativa (calculado - nota)', () => {
    const itens = consolidarItens(
      enviados,
      [{ numero: 1, estado: 'SIMULADO', vCbs: '8.82', vIbs: '0.05' }],
      { 1: { vCbs: '8.80', vIbs: '0.10' } },
    );
    expect(itens[0]).toMatchObject({
      estado: 'divergente',
      diferenca: '-0.05',
    });
  });

  it('diferença positiva maior que a negativa vence', () => {
    const itens = consolidarItens(
      enviados,
      [{ numero: 1, estado: 'SIMULADO', vCbs: '8.90', vIbs: '0.09' }],
      { 1: { vCbs: '8.80', vIbs: '0.10' } },
    );
    expect(itens[0]).toMatchObject({ estado: 'divergente', diferenca: '0.1' });
  });

  it('vIs só é comparado quando a nota traz vIs', () => {
    const semIs = consolidarItens(
      enviados,
      [
        {
          numero: 1,
          estado: 'SIMULADO',
          vCbs: '8.80',
          vIbs: '0.10',
          vIs: '99.00',
        },
      ],
      { 1: { vCbs: '8.80', vIbs: '0.10' } },
    );
    expect(semIs[0]).toMatchObject({ estado: 'ok', diferenca: '0' });
    const comIs = consolidarItens(
      enviados,
      [
        {
          numero: 1,
          estado: 'SIMULADO',
          vCbs: '8.80',
          vIbs: '0.10',
          vIs: '5.00',
        },
      ],
      { 1: { vCbs: '8.80', vIbs: '0.10', vIs: '4.00' } },
    );
    expect(comIs[0]).toMatchObject({
      estado: 'divergente',
      diferenca: '1',
      vIsNota: '4.00',
      vIsCalculado: '5.00',
    });
  });

  it('com grupo mas sem nenhum valor calculado comparável o item é simulado', () => {
    const itens = consolidarItens(
      enviados,
      [{ numero: 1, estado: 'SIMULADO' }],
      { 1: { vCbs: '8.80', vIbs: '0.10' } },
    );
    expect(itens[0]).toMatchObject({ estado: 'simulado', diferenca: null });
  });

  it('sem grupo na nota o item é simulado, sem diferença', () => {
    const itens = consolidarItens(
      enviados,
      [{ numero: 1, estado: 'SIMULADO', vCbs: '8.80', vIbs: '0.10' }],
      undefined,
    );
    expect(itens[0]).toMatchObject({ estado: 'simulado', diferenca: null });
  });

  it('com grupo e valores conferidos o item é ok', () => {
    const itens = consolidarItens(
      enviados,
      [{ numero: 1, estado: 'SIMULADO', vCbs: '8.80', vIbs: '0.10' }],
      { 1: { vCbs: '8.80', vIbs: '0.10' } },
    );
    expect(itens[0].estado).toBe('ok');
  });

  it('valor da calculadora fora do formato decimal não quebra: fica nulo, e só o outro par conta', () => {
    const itens = consolidarItens(
      enviados,
      [{ numero: 1, estado: 'SIMULADO', vCbs: 'x', vIbs: '0.10' }],
      { 1: { vCbs: '8.80', vIbs: '0.10' } },
    );
    expect(itens[0]).toMatchObject({ estado: 'ok', vCbsCalculado: null });
  });
});

describe('consolidarItens: avisos de classificação', () => {
  const enviado = {
    numero: 1,
    cst: '200',
    cClassTrib: '200003',
    baseCalculo: '100.00',
  };

  it('aviso vai junto do item e não muda o estado', () => {
    const [item] = consolidarItens(
      [enviado],
      [{ numero: 1, estado: 'SIMULADO', vCbs: '8.80', vIbs: '0.10' }],
      undefined,
      { 1: ['NCM_INCOMPATIVEL'] },
    );
    expect(item).toMatchObject({
      estado: 'simulado',
      avisos: ['NCM_INCOMPATIVEL'],
    });
  });

  it('aviso sobrevive a item com erro da calculadora, sem virar outro estado', () => {
    const [item] = consolidarItens(
      [enviado],
      [
        {
          numero: 1,
          estado: 'ERRO',
          erro: { codigo: 'REG-1', descricao: 'x' },
        },
      ],
      undefined,
      { 1: ['CLASSIFICACAO_INEXISTENTE'] },
    );
    expect(item).toMatchObject({
      estado: 'erro',
      erroCodigo: 'REG-1',
      avisos: ['CLASSIFICACAO_INEXISTENTE'],
    });
  });

  it('sem aviso, o item sai com lista vazia', () => {
    const [item] = consolidarItens(
      [enviado],
      [{ numero: 1, estado: 'SIMULADO', vCbs: '8.80', vIbs: '0.10' }],
      undefined,
    );
    expect(item.avisos).toEqual([]);
  });
});
