import {
  GeracaoPdfFalhou,
  GeradorPdfNaoConfigurado,
} from '../../dominio/erros';
import type { GeradorPdf } from '../../dominio/portas/gerador-pdf';

// 30 s: o gerador Go renderiza em <1 s; acima disso a chamada ja esta azedando.
const TIMEOUT_MS = 30_000;

// Cliente do gerador oficial de DANFSe (ReceitaFederal/calculadora-rtc-gerador-danfse 1.0.0):
// POST {base}/api/danfse com o XML no corpo (application/xml) devolve o PDF.
// stc: 0 = valida, 2 = cancelada (README do servico).
export class GeradorPdfDanfse implements GeradorPdf {
  constructor(private readonly url: string | undefined) {}

  async gerar(xmlAutorizado: string, cancelada: boolean): Promise<Buffer> {
    if (this.url === undefined) throw new GeradorPdfNaoConfigurado();

    let resposta: Response;
    try {
      resposta = await this.requisitar(this.url, xmlAutorizado, cancelada);
    } catch {
      // Falha de rede/timeout: o pedido segue AUTORIZADA; o proximo download tenta de novo.
      throw new GeracaoPdfFalhou();
    }
    if (!resposta.ok) throw new GeracaoPdfFalhou();

    const pdf = Buffer.from(await resposta.arrayBuffer());
    if (pdf.length === 0) throw new GeracaoPdfFalhou();
    return pdf;
  }

  // Isolado de proposito: o spec espiona este metodo para testar sem rede.
  private async requisitar(
    baseUrl: string,
    xml: string,
    cancelada: boolean,
  ): Promise<Response> {
    const base = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
    return fetch(`${base}/api/danfse?stc=${cancelada ? '2' : '0'}`, {
      method: 'POST',
      headers: { 'content-type': 'application/xml' },
      body: xml,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }
}
