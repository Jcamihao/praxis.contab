import {
  silenciarLogsNest,
  subirServidorRtcFalso,
  type ServidorRtcFalso,
} from '../../test/apoio/servidor-rtc-falso';
import { RtcFacade } from './rtc.facade';

const CLASS_TRIB =
  '/api/calculadora/dados-abertos/classificacoes-tributarias/cbs-ibs/class-trib/200003';
const NBS =
  '/api/calculadora/dados-abertos/classificacoes-tributarias/nbs-aplicavel';
const NCM =
  '/api/calculadora/dados-abertos/classificacoes-tributarias/ncm-aplicavel';
const VERSAO_REGIME = '/api/calculadora/dados-abertos/versao';
const SEIS_HORAS_MS = 6 * 60 * 60 * 1000;
const CINCO_MIN_MS = 5 * 60 * 1000;

const entrada = {
  cClassTrib: '200003',
  nbs: '122013000',
  ncm: '22021000',
  data: '2027-03-15',
};

describe('RtcFacade.validarClassificacao', () => {
  let regime: ServidorRtcFalso;
  let simples: ServidorRtcFalso;
  let relogio: number;
  let versao: string;
  let facade: RtcFacade;
  // Respostas padrão: classe existe, NBS e NCM válidos.
  let respostas: Record<string, { status: number; corpo?: unknown }>;

  const consultas = (caminho: string) =>
    regime.requisicoes.filter((r) => r.caminho === caminho).length;

  beforeEach(async () => {
    silenciarLogsNest();
    relogio = 0;
    versao = '1.7.2';
    respostas = {
      [CLASS_TRIB]: { status: 200, corpo: { codigoClassTrib: '200003' } },
      [NBS]: { status: 200, corpo: { valido: true } },
      [NCM]: { status: 200, corpo: { valido: true } },
    };
    regime = await subirServidorRtcFalso((req) => {
      if (req.caminho === VERSAO_REGIME)
        return { status: 200, corpo: { versaoApp: versao } };
      const resposta = respostas[req.caminho];
      return resposta ?? { status: 404, corpo: { errors: [] } };
    });
    simples = await subirServidorRtcFalso();
    facade = new RtcFacade(
      { regimeRegularUrl: regime.url, simplesNacionalUrl: simples.url },
      {
        espera: () => Promise.resolve(),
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

  it('válido nos três endpoints: sem aviso', async () => {
    await expect(facade.validarClassificacao(entrada)).resolves.toEqual([]);
    expect(consultas(CLASS_TRIB)).toBe(1);
    expect(consultas(NBS)).toBe(1);
    expect(consultas(NCM)).toBe(1);
  });

  it('usa os nomes de parâmetro certos: data no class-trib, dataOcorrenciaFatoGerador no nbs e ncm', async () => {
    await facade.validarClassificacao(entrada);
    const classe = regime.requisicoes.find((r) => r.caminho === CLASS_TRIB);
    const nbs = regime.requisicoes.find((r) => r.caminho === NBS);
    expect(classe?.query.get('data')).toBe('2027-03-15');
    expect(nbs?.query.get('cClassTrib')).toBe('200003');
    expect(nbs?.query.get('nbs')).toBe('122013000');
    expect(nbs?.query.get('dataOcorrenciaFatoGerador')).toBe('2027-03-15');
  });

  it('class-trib 404 vira CLASSIFICACAO_INEXISTENTE e não consulta NBS nem NCM', async () => {
    respostas[CLASS_TRIB] = { status: 404, corpo: { errors: [] } };
    await expect(facade.validarClassificacao(entrada)).resolves.toEqual([
      'CLASSIFICACAO_INEXISTENTE',
    ]);
    expect(consultas(NBS)).toBe(0);
    expect(consultas(NCM)).toBe(0);
  });

  it('valido:false vira NBS_INCOMPATIVEL e NCM_INCOMPATIVEL', async () => {
    respostas[NBS] = { status: 200, corpo: { valido: false } };
    respostas[NCM] = { status: 200, corpo: { valido: false } };
    await expect(facade.validarClassificacao(entrada)).resolves.toEqual([
      'NBS_INCOMPATIVEL',
      'NCM_INCOMPATIVEL',
    ]);
  });

  it('sem NBS e sem NCM no item: só consulta a classe', async () => {
    await expect(
      facade.validarClassificacao({ cClassTrib: '200003', data: '2027-03-15' }),
    ).resolves.toEqual([]);
    expect(consultas(CLASS_TRIB)).toBe(1);
    expect(consultas(NBS)).toBe(0);
    expect(consultas(NCM)).toBe(0);
  });

  it('falha de rede (503 esgotado) não gera aviso e não lança', async () => {
    respostas[CLASS_TRIB] = { status: 503 };
    await expect(facade.validarClassificacao(entrada)).resolves.toEqual([]);
  });

  it('falha em NBS não apaga o aviso de NCM', async () => {
    respostas[NBS] = { status: 500 };
    respostas[NCM] = { status: 200, corpo: { valido: false } };
    await expect(facade.validarClassificacao(entrada)).resolves.toEqual([
      'NCM_INCOMPATIVEL',
    ]);
  });

  it('entrada inválida (data fora do formato) não consulta nada', async () => {
    await expect(
      facade.validarClassificacao({ ...entrada, data: '15/03/2027' }),
    ).resolves.toEqual([]);
    expect(regime.requisicoes).toHaveLength(0);
  });

  it('formato inválido de cClassTrib, NBS ou NCM não vai para a calculadora', async () => {
    await expect(
      facade.validarClassificacao({ ...entrada, cClassTrib: '2000/../1' }),
    ).resolves.toEqual([]);
    expect(regime.requisicoes).toHaveLength(0);
    await expect(
      facade.validarClassificacao({ ...entrada, nbs: '1&x=2', ncm: 'abc' }),
    ).resolves.toEqual([]);
    expect(consultas(NBS)).toBe(0);
    expect(consultas(NCM)).toBe(0);
  });

  it('404 repetido (classe inexistente) não abre o disjuntor', async () => {
    respostas[CLASS_TRIB] = { status: 404 };
    for (let i = 0; i < 6; i++) {
      await facade.validarClassificacao({
        ...entrada,
        data: `2027-03-${10 + i}`,
      });
    }
    // Disjuntor aberto bloquearia as consultas seguintes: as 6 chegam à calculadora.
    expect(consultas(CLASS_TRIB)).toBe(6);
  });

  it('cache: segunda chamada igual não bate na calculadora', async () => {
    await facade.validarClassificacao(entrada);
    await facade.validarClassificacao(entrada);
    expect(consultas(CLASS_TRIB)).toBe(1);
    expect(consultas(NBS)).toBe(1);
    expect(consultas(NCM)).toBe(1);
  });

  it('cache: expira após 6 h', async () => {
    await facade.validarClassificacao(entrada);
    relogio += SEIS_HORAS_MS;
    await facade.validarClassificacao(entrada);
    expect(consultas(CLASS_TRIB)).toBe(2);
  });

  it('cache: a chave inclui a data (outra data consulta de novo)', async () => {
    await facade.validarClassificacao(entrada);
    await facade.validarClassificacao({ ...entrada, data: '2027-06-01' });
    expect(consultas(CLASS_TRIB)).toBe(2);
  });

  it('cache: versão da calculadora mudou, cache zerado', async () => {
    await facade.validarClassificacao(entrada);
    versao = '1.7.3';
    relogio += CINCO_MIN_MS + 1; // a versão é relida depois de 5 min
    await facade.validarClassificacao(entrada);
    expect(consultas(CLASS_TRIB)).toBe(2);
  });

  it('cache: falha não é guardada (próxima chamada tenta de novo)', async () => {
    respostas[CLASS_TRIB] = { status: 503 };
    await facade.validarClassificacao(entrada);
    respostas[CLASS_TRIB] = { status: 200, corpo: {} };
    await expect(facade.validarClassificacao(entrada)).resolves.toEqual([]);
    expect(consultas(CLASS_TRIB)).toBe(4);
  });
});
