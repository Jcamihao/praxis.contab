import { Logger } from '@nestjs/common';
import {
  silenciarLogsNest,
  subirServidorRtcFalso,
  type RequisicaoRecebida,
  type ServidorRtcFalso,
} from '../../test/apoio/servidor-rtc-falso';
import { RtcContratoError, RtcIndisponivelError } from './erros';
import { RtcFacade } from './rtc.facade';
import type { ItemRtc, OperacaoRtc } from './tipos';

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

const operacaoRegime = (
  dhFatoGerador: string,
  itens: ItemRtc[] = [item(1)],
): OperacaoRtc => ({
  id: 'op-1',
  dhFatoGerador,
  uf: 'SP',
  codigoUf: 35,
  municipio: 3550308,
  crt: 3,
  itens,
});

const operacaoSimples = (
  itens: ItemRtc[] = [
    item(1, {
      cAtivSN: '01',
      pIBSSN: '1.25',
      pCBSSN: '2.75',
      ncm: undefined,
      cClassTrib: '000001',
      baseCalculo: '950.00',
    }),
  ],
): OperacaoRtc => ({
  id: 'op-s',
  dhFatoGerador: '2027-03-15T10:00:00-03:00',
  uf: 'SP',
  codigoUf: 35,
  municipio: 3550308,
  crt: 1,
  tpDoc: '55',
  itens,
});

// Item calculado pelo regime regular (formato observado na calculadora 1.6.1).
const objetoRegime = (nObj: number, vCBS = '42.20', vIBS = '0.48') => ({
  nObj,
  estadoItem: 'CALCULO_SIMULADO',
  tribCalc: {
    IBSCBS: {
      CST: '200',
      cClassTrib: '200003',
      gIBSCBS: {
        vBC: '100.00',
        gIBSUF: { vIBSUF: '0.24', memoriaCalculo: 'mc-uf' },
        gIBSMun: { vIBSMun: '0.24' },
        vIBS,
        gCBS: { vCBS, memoriaCalculo: 'mc-cbs' },
      },
    },
  },
});

const objetoRegimeErro = (
  nObj: number,
  codigo: string,
  extra: Record<string, string> = {},
) => ({
  nObj,
  estadoItem: 'INCONSISTENCIA_ENTRADA',
  erros: [
    {
      code: codigo,
      title: 'titulo do catalogo',
      detail: `detalhe ${codigo}`,
      pointer: `#/itens/${nObj - 1}`,
      ...extra,
    },
  ],
});

const respostaRegime = (objetos: unknown[]) => ({ objetos, total: {} });

const ALQ = {
  [ALQ_UNIAO]: { aliquotaReferencia: 0.9 },
  [ALQ_UF]: { aliquotaReferencia: 0.1 },
  [ALQ_MUN]: { aliquotaReferencia: 0.05 },
};

describe('RtcFacade', () => {
  let regime: ServidorRtcFalso;
  let simples: ServidorRtcFalso;
  let relogio: number;
  let facade: RtcFacade;
  const esperas: number[] = [];

  beforeEach(async () => {
    esperas.length = 0;
    silenciarLogsNest();
    relogio = 0;
    regime = await subirServidorRtcFalso();
    simples = await subirServidorRtcFalso();
    facade = new RtcFacade(
      { regimeRegularUrl: regime.url, simplesNacionalUrl: simples.url },
      {
        espera: (ms) => {
          esperas.push(ms);
          return Promise.resolve();
        },
        timeoutMs: 2000,
        agora: () => relogio,
      },
    );
  });

  afterEach(async () => {
    await regime.fechar();
    await simples.fechar();
    jest.restoreAllMocks();
  });

  const respondeRegime = (
    obs: (
      req: RequisicaoRecebida,
      n: number,
    ) =>
      | { status: number; corpo?: unknown; texto?: string; atrasoMs?: number }
      | undefined,
  ) => {
    regime.responder = (req, n) => {
      if (req.caminho === VERSAO_REGIME)
        return { status: 200, corpo: { versaoApp: '9.9.9' } };
      if (ALQ[req.caminho as keyof typeof ALQ])
        return { status: 200, corpo: ALQ[req.caminho as keyof typeof ALQ] };
      return obs(req, n);
    };
  };

  const corpoObs = (requisicao: RequisicaoRecebida) =>
    requisicao.corpo as {
      versao?: string;
      tpDoc?: string;
      itens: Array<Record<string, unknown>>;
    };

  // (a) roteamento por crt
  it('(a) crt 3 chama POST regime-geral e crt 1 chama POST simples-nacional', async () => {
    respondeRegime(() => ({
      status: 200,
      corpo: respostaRegime([objetoRegime(1)]),
    }));
    simples.responder = (req) =>
      req.caminho === VERSAO_SIMPLES
        ? { status: 200, corpo: { versaoApp: '0.0.6' } }
        : {
            status: 200,
            corpo: {
              objetos: [
                {
                  nObj: 1,
                  estadoItem: 'CALCULADO',
                  tribCalc: {
                    vIBSSN: '11.88',
                    vCBSSN: '26.12',
                    IS: { valor: '0.00' },
                  },
                },
              ],
            },
          };

    await facade.calcular(operacaoRegime('2026-06-01T10:00:00-03:00'));
    expect(
      regime.requisicoes
        .filter((r) => r.metodo === 'POST')
        .map((r) => r.caminho),
    ).toEqual([OBS_REGIME]);
    expect(simples.requisicoes).toHaveLength(0);

    await facade.calcular({
      ...operacaoSimples(),
      baseNfse: { valorServico: '105.00', iss: '2.00' },
    });
    expect(
      simples.requisicoes
        .filter((r) => r.metodo === 'POST')
        .map((r) => r.caminho),
    ).toEqual([OBS_SIMPLES]);
    expect(regime.requisicoes.filter((r) => r.metodo === 'POST')).toHaveLength(
      1,
    );
  });

  // (b) aliquotasNominais por data, com a borda 2027-01-01
  describe('(b) aliquotasNominais so a partir de 2027-01-01', () => {
    it('2026-12-31 envia item SEM aliquotasNominais e nao consulta alicotas', async () => {
      respondeRegime(() => ({
        status: 200,
        corpo: respostaRegime([objetoRegime(1)]),
      }));
      await facade.calcular(operacaoRegime('2026-12-31T23:59:00-03:00'));
      const corpo = corpoObs(
        regime.requisicoes.find((r) => r.caminho === OBS_REGIME)!,
      );
      expect(corpo.itens[0]).not.toHaveProperty('aliquotasNominais');
      expect(
        regime.requisicoes.some((r) => r.caminho.includes('aliquota')),
      ).toBe(false);
    });

    it.each(['2027-01-01T00:00:00-03:00', '2027-03-10T10:00:00-03:00'])(
      '%s envia item COM aliquotasNominais (cbs<-uniao, ibsEstadual<-uf, ibsMunicipal<-municipio)',
      async (dh) => {
        respondeRegime(() => ({
          status: 200,
          corpo: respostaRegime([objetoRegime(1)]),
        }));
        await facade.calcular(operacaoRegime(dh));
        const corpo = corpoObs(
          regime.requisicoes.find((r) => r.caminho === OBS_REGIME)!,
        );
        expect(corpo.itens[0].aliquotasNominais).toEqual({
          cbs: 0.9,
          ibsEstadual: 0.1,
          ibsMunicipal: 0.05,
        });
        const data = dh.slice(0, 10);
        const uf = regime.requisicoes.find((r) => r.caminho === ALQ_UF)!;
        expect(uf.query.get('codigoUf')).toBe('35');
        expect(uf.query.get('data')).toBe(data);
        const mun = regime.requisicoes.find((r) => r.caminho === ALQ_MUN)!;
        expect(mun.query.get('codigoMunicipio')).toBe('3550308');
        expect(
          regime.requisicoes
            .find((r) => r.caminho === ALQ_UNIAO)!
            .query.get('data'),
        ).toBe(data);
      },
    );
  });

  // (c) retry
  describe('(c) retry', () => {
    it('503, 503 e 200: sucesso na 3a tentativa, 3 POSTs', async () => {
      respondeRegime((_r, n) =>
        n < 3
          ? { status: 503 }
          : { status: 200, corpo: respostaRegime([objetoRegime(1)]) },
      );
      const res = await facade.calcular(
        operacaoRegime('2026-06-01T10:00:00-03:00'),
      );
      expect(res.itens[0].estado).toBe('SIMULADO');
      expect(
        regime.requisicoes.filter((r) => r.caminho === OBS_REGIME),
      ).toHaveLength(3);
    });

    it('503 tres vezes: RtcIndisponivelError', async () => {
      respondeRegime(() => ({ status: 503 }));
      await expect(
        facade.calcular(operacaoRegime('2026-06-01T10:00:00-03:00')),
      ).rejects.toBeInstanceOf(RtcIndisponivelError);
      expect(
        regime.requisicoes.filter((r) => r.caminho === OBS_REGIME),
      ).toHaveLength(3);
    });
  });

  // (d) erro de item nao derruba os outros
  it('(d) item com REG-011 vira ERRO com codigo e os outros seguem SIMULADO', async () => {
    respondeRegime(() => ({
      status: 200,
      corpo: respostaRegime([
        objetoRegime(1),
        objetoRegimeErro(2, 'REG-011'),
        objetoRegime(3, '7.00'),
      ]),
    }));
    const res = await facade.calcular(
      operacaoRegime('2026-06-01T10:00:00-03:00', [
        item(1),
        item(2, { ncm: '02013000', cClassTrib: '200035' }),
        item(3),
      ]),
    );
    expect(res.itens.map((i) => i.estado)).toEqual([
      'SIMULADO',
      'ERRO',
      'SIMULADO',
    ]);
    expect(res.itens[1].erro).toEqual({
      codigo: 'REG-011',
      descricao: 'detalhe REG-011',
    });
    expect(res.itens[2].vCbs).toBe('7.00');
  });

  // (e) versao vem do endpoint
  it('(e) versao do ResultadoRtc vem de GET versao da calculadora', async () => {
    respondeRegime(() => ({
      status: 200,
      corpo: respostaRegime([objetoRegime(1)]),
    }));
    const res = await facade.calcular(
      operacaoRegime('2026-06-01T10:00:00-03:00'),
    );
    expect(res.versao).toBe('9.9.9');
    expect(res.calculadora).toBe('REGIME_REGULAR');
    expect(
      regime.requisicoes.some(
        (r) => r.metodo === 'GET' && r.caminho === VERSAO_REGIME,
      ),
    ).toBe(true);
  });

  // extras

  it('HTTP 400 da calculadora vira RtcContratoError sem retry (1 chamada)', async () => {
    respondeRegime(() => ({
      status: 400,
      corpo: { errors: [{ code: 'VAL-003' }] },
    }));
    const erro = await facade
      .calcular(operacaoRegime('2026-06-01T10:00:00-03:00'))
      .catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(RtcContratoError);
    expect(erro).not.toBeInstanceOf(RtcIndisponivelError);
    expect(
      regime.requisicoes.filter((r) => r.caminho === OBS_REGIME),
    ).toHaveLength(1);
  });

  it('timeout vira retry e depois RtcIndisponivelError', async () => {
    facade = new RtcFacade(
      { regimeRegularUrl: regime.url, simplesNacionalUrl: simples.url },
      { espera: () => Promise.resolve(), timeoutMs: 50 },
    );
    respondeRegime(() => ({
      status: 200,
      corpo: respostaRegime([]),
      atrasoMs: 300,
    }));
    await expect(
      facade.calcular(operacaoRegime('2026-06-01T10:00:00-03:00')),
    ).rejects.toBeInstanceOf(RtcIndisponivelError);
    expect(
      regime.requisicoes.filter((r) => r.caminho === OBS_REGIME),
    ).toHaveLength(3);
  });

  it('item sem ncm nem nbs e repassado sem esses campos; seu erro volta como ERRO sem derrubar os outros', async () => {
    respondeRegime((req) => {
      const itens = corpoObs(req).itens;
      expect(itens[0]).not.toHaveProperty('ncm');
      expect(itens[0]).not.toHaveProperty('nbs');
      return {
        status: 200,
        corpo: respostaRegime([
          objetoRegimeErro(1, 'REG-004', { detail: 'sem NCM/NBS' }),
          objetoRegime(2),
        ]),
      };
    });
    const res = await facade.calcular(
      operacaoRegime('2026-06-01T10:00:00-03:00', [
        item(1, { ncm: undefined }),
        item(2),
      ]),
    );
    expect(res.itens[0]).toEqual({
      numero: 1,
      estado: 'ERRO',
      erro: { codigo: 'REG-004', descricao: 'sem NCM/NBS' },
    });
    expect(res.itens[1].estado).toBe('SIMULADO');
  });

  it('erro de item sem detail nem title busca a descricao em GET erros e a mantem em cache', async () => {
    const semTexto = {
      nObj: 1,
      estadoItem: 'INCONSISTENCIA_ENTRADA',
      erros: [{ code: 'REG-999' }],
    };
    respondeRegime((req) => {
      if (req.caminho === ERROS_REGIME)
        return {
          status: 200,
          corpo: { codigo: 'REG-999', titulo: 't', descricao: 'do catalogo' },
        };
      return { status: 200, corpo: respostaRegime([semTexto]) };
    });
    const res1 = await facade.calcular(
      operacaoRegime('2026-06-01T10:00:00-03:00'),
    );
    const res2 = await facade.calcular(
      operacaoRegime('2026-06-01T10:00:00-03:00'),
    );
    expect(res1.itens[0].erro).toEqual({
      codigo: 'REG-999',
      descricao: 'do catalogo',
    });
    expect(res2.itens[0].erro?.descricao).toBe('do catalogo');
    expect(
      regime.requisicoes.filter((r) => r.caminho === ERROS_REGIME),
    ).toHaveLength(1);
  });

  it('dois itens na mesma data: 1 chamada por endpoint de aliquota; segunda operacao usa o cache', async () => {
    respondeRegime(() => ({
      status: 200,
      corpo: respostaRegime([objetoRegime(1), objetoRegime(2)]),
    }));
    await facade.calcular(
      operacaoRegime('2027-03-10T10:00:00-03:00', [item(1), item(2)]),
    );
    expect(
      regime.requisicoes.filter((r) => r.caminho === ALQ_UNIAO),
    ).toHaveLength(1);
    expect(regime.requisicoes.filter((r) => r.caminho === ALQ_UF)).toHaveLength(
      1,
    );
    expect(
      regime.requisicoes.filter((r) => r.caminho === ALQ_MUN),
    ).toHaveLength(1);
    await facade.calcular(
      operacaoRegime('2027-03-10T11:00:00-03:00', [item(1)]),
    );
    expect(
      regime.requisicoes.filter((r) => r.caminho === ALQ_UNIAO),
    ).toHaveLength(1);
  });

  it('valores monetarios saem como string identica a da resposta ("42.20", nao 42.2)', async () => {
    respondeRegime(() => ({
      status: 200,
      corpo: respostaRegime([objetoRegime(1, '42.20', '0.10')]),
    }));
    const res = await facade.calcular(
      operacaoRegime('2026-06-01T10:00:00-03:00'),
    );
    expect(res.itens[0].vCbs).toBe('42.20');
    expect(res.itens[0].vIbs).toBe('0.10');
    expect(typeof res.itens[0].vCbs).toBe('string');
    expect(res.itens[0].memoriaCalculo).toContain('mc-cbs');
  });

  it.each([
    [{ valorServico: '105.00' }, '105.00'],
    [
      { valorServico: '105.00', descontoIncondicional: '5.00', iss: '2.00' },
      '98.00',
    ],
  ])(
    'calcula a base NFS-e antes do regime geral: %p',
    async (baseNfse, baseEsperada) => {
      respondeRegime((req) => {
        if (req.caminho === '/api/calculadora/nfse/base-calculo') {
          expect(req.corpo).toEqual({ anoFatoGerador: 2026, ...baseNfse });
          return { status: 200, texto: `{"baseCalculo":${baseEsperada}}` };
        }
        if (req.caminho === OBS_REGIME) {
          expect(corpoObs(req).itens[0].baseCalculo).toBe(baseEsperada);
          return { status: 200, corpo: respostaRegime([objetoRegime(1)]) };
        }
        return undefined;
      });
      const resultado = await facade.calcular({
        ...operacaoRegime('2026-06-01T10:00:00-03:00'),
        baseNfse,
      });
      expect(resultado.itens[0].baseCalculo).toBe(baseEsperada);
    },
  );

  it('não calcula tributos quando a base NFS-e vem inválida', async () => {
    respondeRegime((req) =>
      req.caminho === '/api/calculadora/nfse/base-calculo'
        ? { status: 200, texto: '{"baseCalculo":null}' }
        : undefined,
    );
    await expect(
      facade.calcular({
        ...operacaoRegime('2026-06-01T10:00:00-03:00'),
        baseNfse: { valorServico: '100.00' },
      }),
    ).rejects.toBeInstanceOf(RtcContratoError);
    expect(regime.requisicoes.some((req) => req.caminho === OBS_REGIME)).toBe(
      false,
    );
  });

  it('lê memória de cálculo da calculadora 1.7.2', async () => {
    const objeto = objetoRegime(1);
    const resposta = {
      ...objeto,
      tribCalc: {
        IBSCBS: {
          ...objeto.tribCalc.IBSCBS,
          memoriaCalculo: {
            cbs: 'nova-cbs',
            ibsUF: 'nova-uf',
            ibsMun: 'nova-mun',
          },
          gIBSCBS: { vIBS: '0.48', gCBS: { vCBS: '42.20' } },
        },
      },
    };
    respondeRegime(() => ({ status: 200, corpo: respostaRegime([resposta]) }));
    const resultado = await facade.calcular(
      operacaoRegime('2026-06-01T10:00:00-03:00'),
    );
    expect(resultado.itens[0].memoriaCalculo).toBe(
      'nova-cbs\nnova-uf\nnova-mun',
    );
  });

  it('a versao e cacheada por 5 min e renovada depois', async () => {
    respondeRegime(() => ({
      status: 200,
      corpo: respostaRegime([objetoRegime(1)]),
    }));
    await facade.calcular(operacaoRegime('2026-06-01T10:00:00-03:00'));
    relogio += 4 * 60 * 1000;
    await facade.calcular(operacaoRegime('2026-06-01T10:00:00-03:00'));
    expect(
      regime.requisicoes.filter((r) => r.caminho === VERSAO_REGIME),
    ).toHaveLength(1);
    relogio += 2 * 60 * 1000;
    await facade.calcular(operacaoRegime('2026-06-01T10:00:00-03:00'));
    expect(
      regime.requisicoes.filter((r) => r.caminho === VERSAO_REGIME),
    ).toHaveLength(2);
  });

  it('o corpo para o regime regular manda versao da operacao (exigida pela calculadora)', async () => {
    respondeRegime(() => ({
      status: 200,
      corpo: respostaRegime([objetoRegime(1)]),
    }));
    await facade.calcular(operacaoRegime('2026-06-01T10:00:00-03:00'));
    expect(
      corpoObs(regime.requisicoes.find((r) => r.caminho === OBS_REGIME)!)
        .versao,
    ).toEqual(expect.any(String));
  });

  it('Simples: CRT 1 manda cAtivSN/pIBSSN/pCBSSN, valorImpostoSeletivo 0.00 e nao manda tpRegimeIBSCBS', async () => {
    simples.responder = (req) =>
      req.caminho === VERSAO_SIMPLES
        ? { status: 200, corpo: { versaoApp: '9.9.9' } }
        : {
            status: 200,
            corpo: {
              objetos: [
                {
                  nObj: 1,
                  estadoItem: 'CALCULADO',
                  tribCalc: {
                    vIBSSN: '11.88',
                    vCBSSN: '26.12',
                    IS: { valor: '0.00' },
                  },
                },
              ],
            },
          };
    const res = await facade.calcular(operacaoSimples());
    const corpo = simples.requisicoes.find((r) => r.caminho === OBS_SIMPLES)!
      .corpo as Record<string, unknown>;
    expect(corpo).toMatchObject({ data: '2027-03-15', tpDoc: '55', CRT: '1' });
    expect(corpo).not.toHaveProperty('tpRegimeIBSCBS');
    expect(corpo.itens).toEqual([
      expect.objectContaining({
        numero: 1,
        cAtivSN: '01',
        cClassTrib: '000001',
        baseCalculo: '950.00',
        valorImpostoSeletivo: '0.00',
        pIBSSN: '1.25',
        pCBSSN: '2.75',
      }),
    ]);
    expect(res).toEqual({
      calculadora: 'SIMPLES_NACIONAL',
      versao: '9.9.9',
      itens: [
        {
          numero: 1,
          estado: 'SIMULADO',
          vCbs: '26.12',
          vIbs: '11.88',
          vIs: '0.00',
        },
      ],
    });
    expect(regime.requisicoes).toHaveLength(0);
  });

  it('Simples: NAO_CALCULADO (cAtivSN ausente) vira ERRO, nao SIMULADO vazio', async () => {
    simples.responder = (req) =>
      req.caminho === VERSAO_SIMPLES
        ? { status: 200, corpo: { versaoApp: '0.0.6' } }
        : {
            status: 200,
            corpo: {
              objetos: [
                {
                  nObj: 1,
                  estadoItem: 'NAO_CALCULADO',
                  tribCalc: { vRBSNitem: '950.00', tpRBSN: 1 },
                },
              ],
            },
          };
    const res = await facade.calcular(
      operacaoSimples([
        item(1, {
          cClassTrib: '000001',
          baseCalculo: '950.00',
          pIBSSN: '1.25',
          pCBSSN: '2.75',
        }),
      ]),
    );
    expect(res.versao).toBe('0.0.6');
    expect(res.itens[0].estado).toBe('ERRO');
    expect(res.itens[0].erro?.codigo).toBe('NAO_CALCULADO');
  });

  it('Simples: 422 com VSN-015 (tpDoc sem vigencia) vira RtcContratoError', async () => {
    simples.responder = () => ({
      status: 422,
      corpo: { errors: [{ code: 'VSN-015' }] },
    });
    const erro = await facade
      .calcular(operacaoSimples())
      .catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(RtcContratoError);
    expect((erro as RtcContratoError).codigos).toEqual(['VSN-015']);
  });

  it('nenhum log contem XML, CNPJ nem corpo da operacao; so o id da operacao', async () => {
    const logs: string[] = [];
    for (const metodo of [
      'log',
      'warn',
      'error',
      'debug',
      'verbose',
    ] as const) {
      jest
        .spyOn(Logger.prototype, metodo)
        .mockImplementation((...args: unknown[]) => {
          logs.push(
            args
              .map((a) => (typeof a === 'string' ? a : JSON.stringify(a)))
              .join(' '),
          );
        });
    }
    const segredos = ['<?xml', '12.345.678/0001-95', '12345678000195'];
    respondeRegime((_r, n) =>
      n === 1
        ? {
            status: 503,
            texto: '<?xml version="1.0"?><cnpj>12345678000195</cnpj>',
          }
        : { status: 200, corpo: respostaRegime([objetoRegime(1)]) },
    );
    await facade.calcular(operacaoRegime('2026-06-01T10:00:00-03:00'));
    respondeRegime(() => ({
      status: 422,
      texto:
        '{"errors":[{"code":"VAL-001","detail":"12.345.678/0001-95 <?xml"}]}',
    }));
    await facade
      .calcular(operacaoRegime('2026-06-01T10:00:00-03:00'))
      .catch(() => undefined);
    const todos = logs.join('\n');
    for (const s of segredos) expect(todos).not.toContain(s);
    expect(todos).toContain('op-1');
    expect(todos).toContain('REGIME_REGULAR');
  });
});
