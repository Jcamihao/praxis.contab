import { DisjuntorRtc } from './disjuntor';
import {
  ClassificacaoClient,
  MAX_CONSULTAS_SIMULTANEAS,
} from './classificacao.client';
import { silenciarLogsNest } from '../../test/apoio/servidor-rtc-falso';

const BASE = 'http://rtc.teste/api';
const RAIZ = `${BASE}/calculadora/dados-abertos/classificacoes-tributarias`;

const resposta = (status: number, corpo: unknown = {}) =>
  Promise.resolve(new Response(JSON.stringify(corpo), { status }));

describe('ClassificacaoClient', () => {
  beforeEach(() => silenciarLogsNest());
  afterEach(() => jest.restoreAllMocks());

  it('monta as URLs dos três endpoints', async () => {
    const urls: string[] = [];
    jest.spyOn(global, 'fetch').mockImplementation((url) => {
      urls.push(url as string);
      return resposta(200, { valido: true });
    });
    const c = new ClassificacaoClient(BASE);
    await c.classTribExiste('200003', '2027-03-15');
    await c.nbsValido('200003', '122013000', '2027-03-15');
    await c.ncmValido('200003', '22021000', '2027-03-15');
    expect(urls).toEqual([
      `${RAIZ}/cbs-ibs/class-trib/200003?data=2027-03-15`,
      `${RAIZ}/nbs-aplicavel?cClassTrib=200003&nbs=122013000&dataOcorrenciaFatoGerador=2027-03-15`,
      `${RAIZ}/ncm-aplicavel?cClassTrib=200003&ncm=22021000&dataOcorrenciaFatoGerador=2027-03-15`,
    ]);
  });

  it('codifica caminho e query (sem injeção)', async () => {
    const urls: string[] = [];
    jest.spyOn(global, 'fetch').mockImplementation((url) => {
      urls.push(url as string);
      return resposta(200, { valido: true });
    });
    const c = new ClassificacaoClient(BASE);
    await c.classTribExiste('../x?a=1#', '2027-03-15');
    await c.nbsValido('1&x=2', '9 9&y=3', '2027-03-15');
    expect(urls[0]).toContain('/class-trib/..%2Fx%3Fa%3D1%23?data=');
    expect(urls[1]).toContain('cClassTrib=1%26x%3D2&nbs=9+9%26y%3D3&');
    expect(urls[1]).not.toMatch(/[?&]x=2|[?&]y=3/);
  });

  it('404 no class-trib não conta como indisponibilidade no disjuntor', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(() => resposta(404));
    const disjuntor = new DisjuntorRtc('REGIME_REGULAR');
    const c = new ClassificacaoClient(BASE, { disjuntor });
    for (let i = 0; i < 10; i++) {
      await expect(c.classTribExiste('999999', '2027-03-15')).resolves.toBe(
        false,
      );
    }
  });

  it('limita as consultas simultâneas', async () => {
    let ativas = 0;
    let pico = 0;
    jest.spyOn(global, 'fetch').mockImplementation(async () => {
      ativas++;
      pico = Math.max(pico, ativas);
      await new Promise((r) => setTimeout(r, 5));
      ativas--;
      return new Response('{}', { status: 200 });
    });
    const c = new ClassificacaoClient(BASE);
    await Promise.all(
      Array.from({ length: 40 }, () =>
        c.classTribExiste('200003', '2027-03-15'),
      ),
    );
    expect(pico).toBe(MAX_CONSULTAS_SIMULTANEAS);
  });

  it('erro da consulta libera a vaga', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(() => resposta(400));
    const c = new ClassificacaoClient(BASE);
    const rs = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        c.classTribExiste('200003', '2027-03-15'),
      ),
    );
    expect(rs.every((r) => r.status === 'rejected')).toBe(true);
  });
});
