import {
  DadosPedidoCorrompidos,
  PedidoNaoEncontrado,
  PedidoNaoAutorizado,
} from '../dominio/erros';
import type { GeradorPdf } from '../dominio/portas/gerador-pdf';
import type {
  RepositorioDocumentos,
  TipoDocumento,
} from '../dominio/portas/repositorio-documentos';
import type { RepositorioPedidos } from '../dominio/portas/repositorio-pedidos';

export type PedidoDocumento = {
  escritorioId: string;
  pedidoId: string;
  tipo: TipoDocumento;
};

export type DocumentoBaixado = {
  conteudo: Buffer;
  tipoMime: string;
  nomeArquivo: string;
};

// Estados que tiveram nota autorizada: XML e PDF continuam disponíveis depois do cancelamento.
const AUTORIZADOS = new Set(['AUTORIZADA', 'CANCELADA']);

// Nome de arquivo derivado SO da chave de acesso (nunca de entrada do usuario).
// Chave fora do padrao do leiaute vira nome generico: nada de reflexo de dado no nome.
function nomeArquivo(chave: string | null, tipo: TipoDocumento): string {
  const segura = chave !== null && /^[0-9A-Z]{50}$/.test(chave);
  const base = segura ? chave : 'documento';
  return tipo === 'XML' ? `nfse-${base}.xml` : `danfse-${base}.pdf`;
}

// XML sai so do banco. PDF e gerado sob demanda: se o gerador falhar, o pedido segue
// AUTORIZADA e a proxima tentativa de download gera de novo (falha auxiliar nao desfaz sucesso).
export class BaixarDocumento {
  constructor(
    private readonly pedidos: RepositorioPedidos,
    private readonly documentos: RepositorioDocumentos,
    private readonly gerador: GeradorPdf,
  ) {}

  async executar(p: PedidoDocumento): Promise<DocumentoBaixado> {
    const resumo = await this.pedidos.obterResumo(p.escritorioId, p.pedidoId);
    if (resumo === null) throw new PedidoNaoEncontrado();
    if (!AUTORIZADOS.has(resumo.estado)) throw new PedidoNaoAutorizado();

    if (p.tipo === 'XML') {
      const xml = await this.documentos.obter(
        p.escritorioId,
        p.pedidoId,
        'XML',
      );
      if (xml === null) throw new DadosPedidoCorrompidos();
      return {
        conteudo: xml,
        tipoMime: 'application/xml',
        nomeArquivo: nomeArquivo(resumo.chaveAcesso, 'XML'),
      };
    }

    const cancelada = resumo.estado === 'CANCELADA';
    // PDF de nota cancelada e sempre gerado de novo (stc=2): o PDF gravado na epoca
    // da autorizacao mostraria a nota como valida.
    if (!cancelada) {
      const pronto = await this.documentos.obter(
        p.escritorioId,
        p.pedidoId,
        'PDF',
      );
      if (pronto !== null) {
        return {
          conteudo: pronto,
          tipoMime: 'application/pdf',
          nomeArquivo: nomeArquivo(resumo.chaveAcesso, 'PDF'),
        };
      }
    }

    const xml = await this.documentos.obter(p.escritorioId, p.pedidoId, 'XML');
    if (xml === null) throw new DadosPedidoCorrompidos();
    const pdf = await this.gerador.gerar(xml.toString('utf8'), cancelada);
    if (!cancelada) {
      await this.documentos.salvar(p.escritorioId, p.pedidoId, 'PDF', pdf);
    }
    return {
      conteudo: pdf,
      tipoMime: 'application/pdf',
      nomeArquivo: nomeArquivo(resumo.chaveAcesso, 'PDF'),
    };
  }
}
