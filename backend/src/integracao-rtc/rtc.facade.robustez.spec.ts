import {
  silenciarLogsNest,
  subirServidorRtcFalso,
  type RequisicaoRecebida,
  type RespostaFalsa,
  type ServidorRtcFalso,
} from '../../test/apoio/servidor-rtc-falso';
import {
  RtcContratoError,
  RtcEntradaInvalidaError,
  RtcFacade,
  type ItemRtc,
  type OperacaoRtc,
} from './index';

// Casos de borda e de robustez da fachada: data, alíquotas, numeração dos itens, estados
// desconhecidos, respostas fora do formato e entradas inválidas. Fica separado de
// rtc.facade.spec.ts (fluxo principal) só para o arquivo não crescer demais.

const OBS_REGIME = '/api/calculadora/observabilidade/regime-geral';
const OBS_SIMPLES = '/api/calculadora/observabilidade/simples-nacional';
const VERSAO_REGIME = '/api/calculadora/dados-abertos/versao';
const VERSAO_SIMPLES = '/api/versao';
const ALQ_UNIAO = '/api/calculadora/dados-abertos/aliquota-uniao';
const ALQ_UF = '/api/calculadora/dados-abertos/aliquota-uf';
const ALQ_MUN = '/api/calculadora/dados-abertos/aliquota-municipio';
const ERROS_REGIME = '/api/calculadora/observabilidade/erros';

const item = (numero: number, extra: Partial<ItemRtc> = {}): ItemRtc => ({
  numero,
  ncm: '10063021',
  cst: '200',
  cClassTrib: '200003',
  baseCalculo: '100.00',
  ...extra,
});

const operacao = (
  dhFatoGerador: string,
  extra: Partial<OperacaoRtc> = {},
): OperacaoRtc => ({
  id: 'op-r',
  dhFatoGerador,
  uf: 'SP',
  codigoUf: 35,
  municipio: 3550308,
  crt: 3,
  itens: [item(1)],
  ...extra,
});

const operacaoSimples = (itens: ItemRtc[]): OperacaoRtc => ({
  id: 'op-s',
  dhFatoGerador: '2027-03-15T10:00:00-03:00',
  uf: 'SP',
  codigoUf: 35,
  municipio: 3550308,
  crt: 1,
  tpDoc: '55',
  itens,
});

const itemSimples = (numero: number): ItemRtc =>
  item(numero, {
    ncm: undefined,
    cAtivSN: '01',
    cClassTrib: '000001',
    pIBSSN: '1.25',
    pCBSSN: '2.75',
  });

const objetoRegime = (nObj: number, vCBS: string, extraTrib = {}) => ({
  nObj,
  estadoItem: 'CALCULADO',
  tribCalc: {
    IBSCBS: { gIBSCBS: { vIBS: `${nObj}.50`, gCBS: { vCBS } } },
    ...extraTrib,
  },
});

const objetoSimples = (nObj: number, vCBSSN: string) => ({
  nObj,
  estadoItem: 'CALCULADO',
  tribCalc: { vIBSSN: `${nObj}.50`, vCBSSN, IS: { valor: '0.00' } },
});

describe('RtcFacade: robustez', () => {
  let regime: ServidorRtcFalso;
  let simples: ServidorRtcFalso;
  let facade: RtcFacade;

  beforeEach(async () => {
    silenciarLogsNest();
    regime = await subirServidorRtcFalso();
    simples = await subirServidorRtcFalso();
    facade = new RtcFacade(
      { regimeRegularUrl: regime.url, simplesNacionalUrl: simples.url },
      { espera: () => Promise.resolve(), timeoutMs: 2000 },
    );
  });
  afterEach(async () => {
    await regime.fechar();
    await simples.fechar();
    jest.restoreAllMocks();
  });

  // Alíquotas variam por codigoUf, município e data, para o cache não poder ignorar nenhum deles.
  const respondeRegime = (
    obs: (req: RequisicaoRecebida) => RespostaFalsa | undefined,
  ) => {
    regime.responder = (req) => {
      if (req.caminho === VERSAO_REGIME)
        return { status: 200, corpo: { versaoApp: '9.9.9' } };
      const uf = Number(req.query.get('codigoUf'));
      const mun = Number(req.query.get('codigoMunicipio'));
      const dia = Number(req.query.get('data')?.slice(8, 10));
      if (req.caminho === ALQ_UNIAO)
        return { status: 200, corpo: { aliquotaReferencia: 1 + dia / 100 } };
      if (req.caminho === ALQ_UF)
        return { status: 200, corpo: { aliquotaReferencia: uf / 100 + dia } };
      if (req.caminho === ALQ_MUN)
        return {
          status: 200,
          corpo: { aliquotaReferencia: (mun % 1000) / 1000 },
        };
      return obs(req);
    };
  };
  const respondeSimples = (
    obs: () => RespostaFalsa,
    versao: RespostaFalsa = { status: 200, corpo: { versaoApp: '0.0.6' } },
  ) => {
    simples.responder = (req) =>
      req.caminho === VERSAO_SIMPLES ? versao : obs();
  };
  const ok = (objetos: unknown[]) => () => ({
    status: 200,
    corpo: { objetos },
  });
  const corpoRegime = () =>
    regime.requisicoes
      .filter((r) => r.caminho === OBS_REGIME)
      .map((r) => r.corpo as { itens: Array<{ aliquotasNominais?: unknown }> });

  describe('data do fato gerador: calendário do próprio documento, não o instante UTC', () => {
    it('2026-12-31T23:30:00-03:00 (que é 2027-01-01T02:30Z) NAO recebe aliquotasNominais', async () => {
      respondeRegime(ok([objetoRegime(1, '1.00')]));
      await facade.calcular(operacao('2026-12-31T23:30:00-03:00'));
      expect(corpoRegime()[0].itens[0]).not.toHaveProperty('aliquotasNominais');
      expect(regime.requisicoes.some((r) => r.caminho === ALQ_UNIAO)).toBe(
        false,
      );
    });

    it('2027-01-01T01:00:00+09:00 (que é 2026-12-31T16:00Z) recebe aliquotasNominais de 2027-01-01', async () => {
      respondeRegime(ok([objetoRegime(1, '1.00')]));
      await facade.calcular(operacao('2027-01-01T01:00:00+09:00'));
      expect(corpoRegime()[0].itens[0]).toHaveProperty('aliquotasNominais');
      const uniao = regime.requisicoes.find((r) => r.caminho === ALQ_UNIAO)!;
      expect(uniao.query.get('data')).toBe('2027-01-01');
    });
  });

  describe('aliquotasNominais: mapeamento e chave do cache', () => {
    const nominais = async (op: OperacaoRtc) => {
      await facade.calcular(op);
      return corpoRegime().at(-1)!.itens[0].aliquotasNominais;
    };

    it('cbs <- uniao, ibsEstadual <- uf, ibsMunicipal <- municipio (valores distintos)', async () => {
      respondeRegime(ok([objetoRegime(1, '1.00')]));
      // dia 10: uniao 1.1; uf 35: 0.35 + 10 = 10.35; municipio 3550308: 0.308
      expect(await nominais(operacao('2027-03-10T10:00:00-03:00'))).toEqual({
        cbs: 1.1,
        ibsEstadual: 10.35,
        ibsMunicipal: 0.308,
      });
    });

    it('mesma (data, codigoUf, municipio): 1 chamada por endpoint; mudar QUALQUER parte da chave busca de novo', async () => {
      respondeRegime(ok([objetoRegime(1, '1.00')]));
      const base = operacao('2027-03-10T10:00:00-03:00');
      await nominais(base);
      await nominais({ ...base });
      expect(
        regime.requisicoes.filter((r) => r.caminho === ALQ_UF),
      ).toHaveLength(1);

      // outro codigoUf (e o mesmo município): ibsEstadual tem que ser o do novo UF
      const outraUf = await nominais({ ...base, codigoUf: 43 });
      expect((outraUf as { ibsEstadual: number }).ibsEstadual).toBe(10.43);
      // outro município (mesma UF): ibsMunicipal tem que ser o do novo município
      const outroMun = await nominais({ ...base, municipio: 4314902 });
      expect((outroMun as { ibsMunicipal: number }).ibsMunicipal).toBe(0.902);
      // outro dia (mesma UF e município): cbs tem que ser o do novo dia
      const outroDia = await nominais({
        ...base,
        dhFatoGerador: '2027-03-11T10:00:00-03:00',
      });
      expect((outroDia as { cbs: number }).cbs).toBe(1.11);
    });

    it('falha numa alíquota não fica em cache: a próxima operação tenta de novo', async () => {
      let falhar = true;
      respondeRegime(ok([objetoRegime(1, '1.00')]));
      const base = regime.responder;
      regime.responder = (req, n) =>
        falhar && req.caminho === ALQ_MUN ? { status: 400 } : base(req, n);
      await expect(
        facade.calcular(operacao('2027-03-10T10:00:00-03:00')),
      ).rejects.toBeInstanceOf(RtcContratoError);
      falhar = false;
      const res = await facade.calcular(operacao('2027-03-10T10:00:00-03:00'));
      expect(res.itens[0].estado).toBe('SIMULADO');
    });

    it('alíquota que não é número vira RtcContratoError (nunca 0 por omissão)', async () => {
      respondeRegime(ok([objetoRegime(1, '1.00')]));
      const base = regime.responder;
      regime.responder = (req, n) =>
        req.caminho === ALQ_UF
          ? { status: 200, corpo: { aliquotaReferencia: '0.1' } }
          : base(req, n);
      await expect(
        facade.calcular(operacao('2027-03-10T10:00:00-03:00')),
      ).rejects.toMatchObject({ codigos: ['ALIQUOTA_AUSENTE'] });
    });
  });

  describe('numeração: nObj da resposta casa com numero do item', () => {
    it('regime: resposta fora de ordem e numeração não sequencial; cada resultado no seu item', async () => {
      respondeRegime(
        ok([
          objetoRegime(9, '9.99'),
          objetoRegime(5, '5.55'),
          objetoRegime(7, '7.77'),
        ]),
      );
      const res = await facade.calcular(
        operacao('2026-06-01T10:00:00-03:00', {
          itens: [item(5), item(7), item(9)],
        }),
      );
      expect(res.itens.map((i) => [i.numero, i.vCbs, i.vIbs])).toEqual([
        [5, '5.55', '5.50'],
        [7, '7.77', '7.50'],
        [9, '9.99', '9.50'],
      ]);
    });

    it('simples: mesma garantia', async () => {
      respondeSimples(
        ok([
          objetoSimples(3, '3.33'),
          objetoSimples(1, '1.11'),
          objetoSimples(2, '2.22'),
        ]),
      );
      const res = await facade.calcular(
        operacaoSimples([itemSimples(1), itemSimples(2), itemSimples(3)]),
      );
      expect(res.itens.map((i) => [i.numero, i.vCbs])).toEqual([
        [1, '1.11'],
        [2, '2.22'],
        [3, '3.33'],
      ]);
    });

    it('item da operação ausente na resposta: RtcContratoError ITEM_AUSENTE, nunca sucesso parcial', async () => {
      respondeRegime(ok([objetoRegime(1, '1.00')]));
      await expect(
        facade.calcular(
          operacao('2026-06-01T10:00:00-03:00', { itens: [item(1), item(2)] }),
        ),
      ).rejects.toMatchObject({ codigos: ['ITEM_AUSENTE'] });
    });

    it('simples: item com erro nao derruba os outros', async () => {
      respondeSimples(
        ok([
          objetoSimples(1, '1.11'),
          {
            nObj: 2,
            estadoItem: 'INCONSISTENCIA_ENTRADA',
            erros: [{ code: 'VSN-007', detail: 'base negativa' }],
          },
          objetoSimples(3, '3.33'),
        ]),
      );
      const res = await facade.calcular(
        operacaoSimples([itemSimples(1), itemSimples(2), itemSimples(3)]),
      );
      expect(res.itens.map((i) => i.estado)).toEqual([
        'SIMULADO',
        'ERRO',
        'SIMULADO',
      ]);
      expect(res.itens[1].erro).toEqual({
        codigo: 'VSN-007',
        descricao: 'base negativa',
      });
    });
  });

  describe('estado do item que não é de sucesso nunca vira SIMULADO', () => {
    it.each([
      ['regime, estado desconhecido sem erros', 'regime', 'ALGO_NOVO'],
      ['simples, estado desconhecido sem erros', 'simples', 'ALGO_NOVO'],
      ['regime, estadoItem ausente', 'regime', undefined],
      ['simples, estadoItem ausente', 'simples', undefined],
    ])('%s: ERRO ESTADO_INESPERADO', async (_nome, qual, estadoItem) => {
      const objeto = { nObj: 1, estadoItem };
      if (qual === 'regime') {
        respondeRegime(ok([objeto]));
        const res = await facade.calcular(
          operacao('2026-06-01T10:00:00-03:00'),
        );
        expect(res.itens[0]).toMatchObject({
          estado: 'ERRO',
          erro: { codigo: 'ESTADO_INESPERADO' },
        });
        expect(res.itens[0]).not.toHaveProperty('vCbs');
      } else {
        respondeSimples(ok([objeto]));
        const res = await facade.calcular(operacaoSimples([itemSimples(1)]));
        expect(res.itens[0]).toMatchObject({
          estado: 'ERRO',
          erro: { codigo: 'ESTADO_INESPERADO' },
        });
      }
    });

    it('simples NAO_CALCULADO sem erro: ERRO NAO_CALCULADO, sem valores', async () => {
      respondeSimples(
        ok([
          {
            nObj: 1,
            estadoItem: 'NAO_CALCULADO',
            tribCalc: { vRBSNitem: '950.00' },
          },
        ]),
      );
      const res = await facade.calcular(operacaoSimples([itemSimples(1)]));
      expect(res.itens[0]).toMatchObject({
        numero: 1,
        estado: 'ERRO',
        erro: { codigo: 'NAO_CALCULADO' },
      });
      expect(res.itens[0].vCbs).toBeUndefined();
      expect(res.itens[0].vIbs).toBeUndefined();
    });

    it('estado de erro com código usa o código da calculadora', async () => {
      respondeRegime(
        ok([
          { nObj: 1, estadoItem: 'ALGO_NOVO', erros: [{ code: 'REG-777' }] },
        ]),
      );
      const base = regime.responder;
      regime.responder = (req, n) =>
        req.caminho === ERROS_REGIME
          ? { status: 200, corpo: { descricao: 'do catalogo' } }
          : base(req, n);
      const res = await facade.calcular(operacao('2026-06-01T10:00:00-03:00'));
      expect(res.itens[0].erro).toEqual({
        codigo: 'REG-777',
        descricao: 'do catalogo',
      });
    });

    it('falha ao buscar a descrição no catálogo não derruba a operação nem os outros itens', async () => {
      respondeRegime(
        ok([
          objetoRegime(1, '1.00'),
          {
            nObj: 2,
            estadoItem: 'INCONSISTENCIA_ENTRADA',
            erros: [{ code: 'REG-777' }],
          },
        ]),
      );
      const base = regime.responder;
      regime.responder = (req, n) =>
        req.caminho === ERROS_REGIME ? { status: 503 } : base(req, n);
      const res = await facade.calcular(
        operacao('2026-06-01T10:00:00-03:00', { itens: [item(1), item(2)] }),
      );
      expect(res.itens[0].estado).toBe('SIMULADO');
      expect(res.itens[1]).toMatchObject({
        estado: 'ERRO',
        erro: { codigo: 'REG-777', descricao: 'INCONSISTENCIA_ENTRADA' },
      });
    });

    it('código vindo da calculadora vai codificado na URL do catálogo', async () => {
      respondeRegime(
        ok([{ nObj: 1, estadoItem: 'X', erros: [{ code: 'A&codigo=B#' }] }]),
      );
      const base = regime.responder;
      regime.responder = (req, n) =>
        req.caminho === ERROS_REGIME ? { status: 404 } : base(req, n);
      await facade.calcular(operacao('2026-06-01T10:00:00-03:00'));
      const req = regime.requisicoes.find((r) => r.caminho === ERROS_REGIME)!;
      expect([...req.query.keys()]).toEqual(['codigo']);
      expect(req.query.get('codigo')).toBe('A&codigo=B#');
    });
  });

  it('simples: sem detail nem title busca a descricao no catalogo do Simples, com o codigo codificado na URL', async () => {
    simples.responder = (req) => {
      if (req.caminho === VERSAO_SIMPLES)
        return { status: 200, corpo: { versaoApp: '0.0.6' } };
      if (req.caminho === `${OBS_SIMPLES}/erros`)
        return { status: 200, corpo: { descricao: 'do catalogo simples' } };
      return {
        status: 200,
        corpo: {
          objetos: [
            {
              nObj: 1,
              estadoItem: 'INCONSISTENCIA_ENTRADA',
              erros: [{ code: 'VSN-A&codigo=B#' }],
            },
          ],
        },
      };
    };
    const res = await facade.calcular(operacaoSimples([itemSimples(1)]));
    expect(res.itens[0].erro).toEqual({
      codigo: 'VSN-A&codigo=B#',
      descricao: 'do catalogo simples',
    });
    const req = simples.requisicoes.find(
      (r) => r.caminho === `${OBS_SIMPLES}/erros`,
    )!;
    expect([...req.query.keys()]).toEqual(['codigo']);
    expect(req.query.get('codigo')).toBe('VSN-A&codigo=B#');
  });

  describe('resposta 200 fora do formato nunca vira sucesso vazio nem estoura TypeError', () => {
    it.each([
      ['sem objetos', { total: {} }],
      ['objetos que não é lista', { objetos: {} }],
      ['null', null],
      ['lista no topo', []],
      ['texto', 'ok'],
    ])('regime, %s: RtcContratoError RESPOSTA_INVALIDA', async (_n, corpo) => {
      respondeRegime(() => ({ status: 200, corpo }));
      await expect(
        facade.calcular(operacao('2026-06-01T10:00:00-03:00')),
      ).rejects.toMatchObject({
        name: 'RtcContratoError',
        codigos: ['RESPOSTA_INVALIDA'],
      });
    });

    it('simples sem objetos: RtcContratoError RESPOSTA_INVALIDA', async () => {
      respondeSimples(() => ({ status: 200, corpo: { outra: 1 } }));
      await expect(
        facade.calcular(operacaoSimples([itemSimples(1)])),
      ).rejects.toMatchObject({ codigos: ['RESPOSTA_INVALIDA'] });
    });

    it('objetos vazio para operação com itens: ITEM_AUSENTE', async () => {
      respondeRegime(ok([]));
      await expect(
        facade.calcular(operacao('2026-06-01T10:00:00-03:00')),
      ).rejects.toMatchObject({ codigos: ['ITEM_AUSENTE'] });
    });

    it('corpo vazio e corpo que não é JSON: RtcContratoError', async () => {
      for (const texto of ['', '<html>502 Bad Gateway</html>']) {
        respondeRegime(() => ({ status: 200, texto }));
        await expect(
          facade.calcular(operacao('2026-06-01T10:00:00-03:00')),
        ).rejects.toBeInstanceOf(RtcContratoError);
      }
    });

    it('versão ausente ou vazia: RtcContratoError VERSAO_INVALIDA', async () => {
      respondeRegime(ok([objetoRegime(1, '1.00')]));
      const base = regime.responder;
      for (const corpo of [{}, { versaoApp: '' }, { versaoApp: 1 }, null]) {
        regime.responder = (req, n) =>
          req.caminho === VERSAO_REGIME ? { status: 200, corpo } : base(req, n);
        await expect(
          facade.calcular(operacao('2026-06-01T10:00:00-03:00')),
        ).rejects.toMatchObject({ codigos: ['VERSAO_INVALIDA'] });
      }
    });

    it('item calculado sem CBS ou IBS: TRIBUTOS_AUSENTES', async () => {
      respondeRegime(ok([{ nObj: 1, estadoItem: 'CALCULADO', tribCalc: {} }]));
      await expect(
        facade.calcular(operacao('2026-06-01T10:00:00-03:00')),
      ).rejects.toMatchObject({ codigos: ['TRIBUTOS_AUSENTES'] });
    });

    it('dinheiro que vem como número JSON não é aceito (perderia o formato): TRIBUTOS_AUSENTES', async () => {
      respondeRegime(
        ok([
          {
            nObj: 1,
            estadoItem: 'CALCULADO',
            tribCalc: {
              IBSCBS: { gIBSCBS: { vIBS: 0.1, gCBS: { vCBS: 42.2 } } },
            },
          },
        ]),
      );
      await expect(
        facade.calcular(operacao('2026-06-01T10:00:00-03:00')),
      ).rejects.toMatchObject({ codigos: ['TRIBUTOS_AUSENTES'] });
    });

    it('mensagem do erro não traz corpo da resposta nem da operação', async () => {
      respondeRegime(() => ({
        status: 200,
        texto: '<?xml?><cnpj>12345678000195</cnpj>',
      }));
      const erro = await facade
        .calcular(operacao('2026-06-01T10:00:00-03:00'))
        .catch((e: unknown) => e);
      expect(erro).toBeInstanceOf(Error);
      expect((erro as Error).message).not.toMatch(/xml|12345678000195|op-r/);
    });
  });

  describe('Imposto Seletivo (vIs): mapeado só com fake, NAO verificado ao vivo', () => {
    it('regime: tribCalc.IS.vIS vira vIs string; sem bloco IS, vIs fica ausente', async () => {
      respondeRegime(
        ok([
          objetoRegime(1, '1.00', { IS: { vIS: '12.30' } }),
          objetoRegime(2, '2.00'),
        ]),
      );
      const res = await facade.calcular(
        operacao('2026-06-01T10:00:00-03:00', { itens: [item(1), item(2)] }),
      );
      expect(res.itens[0].vIs).toBe('12.30');
      expect(res.itens[1].vIs).toBeUndefined();
    });
  });

  describe('entrada inválida: nada vai à calculadora', () => {
    it.each([
      ['dhFatoGerador lixo', operacao('amanhã')],
      ['dhFatoGerador mês 13', operacao('2027-13-45T10:00:00-03:00')],
      ['dhFatoGerador 30 de fevereiro', operacao('2027-02-30T10:00:00-03:00')],
      [
        'uf minúscula/injeção',
        operacao('2026-06-01T10:00:00-03:00', { uf: 'S&' }),
      ],
      [
        'municipio texto de injeção',
        operacao('2027-03-10T10:00:00-03:00', {
          municipio: '1&data=2026-01-01' as unknown as number,
        }),
      ],
      [
        'municipio fracionado',
        operacao('2026-06-01T10:00:00-03:00', { municipio: 1.5 }),
      ],
      [
        'codigoUf texto de injeção (2027)',
        operacao('2027-03-10T10:00:00-03:00', {
          codigoUf: '35&x=1' as unknown as number,
        }),
      ],
      ['sem itens', operacao('2026-06-01T10:00:00-03:00', { itens: [] })],
      ['id vazio', operacao('2026-06-01T10:00:00-03:00', { id: '' })],
    ])('%s: RtcEntradaInvalidaError e zero chamadas', async (_n, op) => {
      await expect(facade.calcular(op)).rejects.toBeInstanceOf(
        RtcEntradaInvalidaError,
      );
      expect(regime.requisicoes).toHaveLength(0);
      expect(simples.requisicoes).toHaveLength(0);
    });

    it('mensagem do erro traz só o nome do campo, não o valor', async () => {
      const erro = await facade
        .calcular(operacao('2026-06-01T10:00:00-03:00', { uf: 'S&' }))
        .catch((e: unknown) => e);
      expect(erro).toBeInstanceOf(Error);
      expect((erro as Error).message).toContain('uf');
      expect((erro as Error).message).not.toContain('S&');
    });

    it('simples: dhFatoGerador inválido também é recusado; sem itens também', async () => {
      await expect(
        facade.calcular({
          ...operacaoSimples([itemSimples(1)]),
          dhFatoGerador: 'x',
        }),
      ).rejects.toBeInstanceOf(RtcEntradaInvalidaError);
      await expect(facade.calcular(operacaoSimples([]))).rejects.toBeInstanceOf(
        RtcEntradaInvalidaError,
      );
      expect(simples.requisicoes).toHaveLength(0);
    });

    it('crt fora de 1 e 3 (JS sem tipo) lança sem chamar ninguém', () => {
      expect(() =>
        facade.calcular({
          ...operacao('2026-06-01T10:00:00-03:00'),
          crt: 2 as 1,
        }),
      ).toThrow(/crt/);
      expect(regime.requisicoes).toHaveLength(0);
    });
  });

  it('o corpo do simples sai com a data do calendário do documento e os endpoints certos', async () => {
    respondeSimples(ok([objetoSimples(1, '1.11')]));
    await facade.calcular({
      ...operacaoSimples([itemSimples(1)]),
      dhFatoGerador: '2027-01-01T00:30:00-03:00',
    });
    const r = simples.requisicoes.find((x) => x.caminho === OBS_SIMPLES)!;
    expect(r.corpo).toMatchObject({ data: '2027-01-01' });
  });
});
