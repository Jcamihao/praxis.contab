import {
  GeracaoPdfFalhou,
  GeradorPdfNaoConfigurado,
} from '../../dominio/erros';
import { GeradorPdfDanfse } from './gerador-pdf-danfse';

const URL_BASE = 'http://danfse:8080';
const XML = '<NFS-e>xml autorizado</NFS-e>';

type ChamadaInterna = [string, string, boolean];

function comRequisitarEspiado(
  gerador: GeradorPdfDanfse,
  acao: (() => Promise<Response>) | Response,
): jest.SpyInstance {
  const espiao = jest.spyOn(
    gerador as unknown as {
      requisitar: (...args: ChamadaInterna) => Promise<Response>;
    },
    'requisitar',
  );
  if (acao instanceof Response) espiao.mockResolvedValue(acao);
  else espiao.mockImplementation(acao);
  return espiao;
}

function resposta(status: number, bytes: ArrayBuffer): Response {
  return new Response(bytes.byteLength > 0 ? new Uint8Array(bytes) : null, {
    status,
  });
}

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46]).buffer; // "%PDF"

afterEach(() => jest.restoreAllMocks());

describe('GeradorPdfDanfse', () => {
  it('sem EMISSAO_DANFSE_URL configurada responde GERADOR_PDF_NAO_CONFIGURADO sem chamar ninguem', async () => {
    const gerador = new GeradorPdfDanfse(undefined);
    await expect(gerador.gerar(XML, false)).rejects.toThrow(
      GeradorPdfNaoConfigurado,
    );
  });

  it('gera PDF e repassa XML e situacao para o servico', async () => {
    const gerador = new GeradorPdfDanfse(URL_BASE);
    const espiao = comRequisitarEspiado(gerador, resposta(200, PDF));
    const pdf = await gerador.gerar(XML, false);
    expect([...pdf]).toEqual([0x25, 0x50, 0x44, 0x46]);
    expect(espiao.mock.calls[0]).toEqual([URL_BASE, XML, false]);
  });

  it('nota cancelada pede stc=2 na URL de verdade', async () => {
    const fetchEspiao = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(resposta(200, PDF));
    const gerador = new GeradorPdfDanfse(`${URL_BASE}/`);
    await gerador.gerar(XML, true);
    const [url, init] = fetchEspiao.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://danfse:8080/api/danfse?stc=2');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['content-type']).toBe(
      'application/xml',
    );
  });

  it('400 do gerador (XML invalido) vira GeracaoPdfFalhou', async () => {
    const gerador = new GeradorPdfDanfse(URL_BASE);
    comRequisitarEspiado(gerador, resposta(400, new ArrayBuffer(0)));
    await expect(gerador.gerar(XML, false)).rejects.toThrow(GeracaoPdfFalhou);
  });

  it('resposta 200 sem corpo vira GeracaoPdfFalhou (nao devolve PDF vazio)', async () => {
    const gerador = new GeradorPdfDanfse(URL_BASE);
    comRequisitarEspiado(gerador, resposta(200, new ArrayBuffer(0)));
    await expect(gerador.gerar(XML, false)).rejects.toThrow(GeracaoPdfFalhou);
  });

  it('falha de rede ou timeout vira GeracaoPdfFalhou', async () => {
    const gerador = new GeradorPdfDanfse(URL_BASE);
    comRequisitarEspiado(gerador, () => Promise.reject(new Error('timeout')));
    await expect(gerador.gerar(XML, false)).rejects.toThrow(GeracaoPdfFalhou);
  });
});
