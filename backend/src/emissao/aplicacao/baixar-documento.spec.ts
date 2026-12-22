import {
  DadosPedidoCorrompidos,
  GeracaoPdfFalhou,
  PedidoNaoEncontrado,
  PedidoNaoAutorizado,
} from '../dominio/erros';
import type { GeradorPdf } from '../dominio/portas/gerador-pdf';
import type {
  RepositorioDocumentos,
  TipoDocumento,
} from '../dominio/portas/repositorio-documentos';
import type { RepositorioPedidos } from '../dominio/portas/repositorio-pedidos';
import type { EstadoPedido } from '../dominio/estado-pedido';
import type { ResumoPedido } from '../dominio/pedido';
import { BaixarDocumento } from './baixar-documento';

const ESCRITORIO = '11111111-1111-4111-8111-111111111111';
const PEDIDO = '22222222-2222-4222-8222-222222222222';
const CHAVE = `${'0'.repeat(49)}1`;
const XML_AUTORIZADO = '<NFS-e>autorizada</NFS-e>';

function resumo(estado: EstadoPedido): ResumoPedido {
  return {
    id: PEDIDO,
    clienteId: '33333333-3333-4333-8333-333333333333',
    estado,
    serie: '1',
    numeroDps: 1,
    chaveAcesso:
      estado === 'AUTORIZADA' || estado === 'CANCELADA' ? CHAVE : null,
    motivos: [],
    criadoEm: new Date('2026-12-20T12:00:00.000Z'),
    atualizadoEm: new Date('2026-12-20T12:01:00.000Z'),
  };
}

class DocumentosFake implements RepositorioDocumentos {
  readonly armazenamento = new Map<string, Buffer>();
  leituras: string[] = [];
  escritas: string[] = [];

  salvar(
    _e: string,
    pedidoId: string,
    tipo: TipoDocumento,
    conteudo: Buffer,
  ): Promise<void> {
    this.escritas.push(`${pedidoId}:${tipo}`);
    this.armazenamento.set(`${pedidoId}:${tipo}`, conteudo);
    return Promise.resolve();
  }

  obter(
    _e: string,
    pedidoId: string,
    tipo: TipoDocumento,
  ): Promise<Buffer | null> {
    this.leituras.push(`${pedidoId}:${tipo}`);
    return Promise.resolve(
      this.armazenamento.get(`${pedidoId}:${tipo}`) ?? null,
    );
  }
}

class GeradorFake implements GeradorPdf {
  readonly chamadas: Array<{ xml: string; cancelada: boolean }> = [];
  falhar = false;
  conteudo = Buffer.from('%PDF-fake');

  gerar(xml: string, cancelada: boolean): Promise<Buffer> {
    this.chamadas.push({ xml, cancelada });
    if (this.falhar) return Promise.reject(new GeracaoPdfFalhou());
    return Promise.resolve(this.conteudo);
  }
}

function cass(
  estado: EstadoPedido | null,
  documentos = new DocumentosFake(),
  gerador = new GeradorFake(),
) {
  const pedidos = {
    obterResumo: (_e: string, id: string) =>
      Promise.resolve(estado === null || id !== PEDIDO ? null : resumo(estado)),
  } as unknown as RepositorioPedidos;
  return {
    documentos,
    gerador,
    caso: new BaixarDocumento(pedidos, documentos, gerador),
  };
}

describe('BaixarDocumento', () => {
  it('pedido inexistente ou de outro escritorio vira PedidoNaoEncontrado', async () => {
    const { caso } = cass(null);
    await expect(
      caso.executar({
        escritorioId: ESCRITORIO,
        pedidoId: PEDIDO,
        tipo: 'XML',
      }),
    ).rejects.toThrow(PedidoNaoEncontrado);
  });

  it('pedido nao autorizado (PENDENTE) responde PedidoNaoAutorizado', async () => {
    const { caso } = cass('PENDENTE');
    await expect(
      caso.executar({
        escritorioId: ESCRITORIO,
        pedidoId: PEDIDO,
        tipo: 'XML',
      }),
    ).rejects.toThrow(PedidoNaoAutorizado);
  });

  it('REJEITADA nao tem documento', async () => {
    const { caso } = cass('REJEITADA');
    await expect(
      caso.executar({
        escritorioId: ESCRITORIO,
        pedidoId: PEDIDO,
        tipo: 'PDF',
      }),
    ).rejects.toThrow(PedidoNaoAutorizado);
  });

  it('AUTORIZADA entrega o XML do banco com nome derivado da chave', async () => {
    const { documentos, caso } = cass('AUTORIZADA');
    await documentos.salvar(
      ESCRITORIO,
      PEDIDO,
      'XML',
      Buffer.from(XML_AUTORIZADO),
    );
    const doc = await caso.executar({
      escritorioId: ESCRITORIO,
      pedidoId: PEDIDO,
      tipo: 'XML',
    });
    expect(doc.conteudo.toString('utf8')).toBe(XML_AUTORIZADO);
    expect(doc.tipoMime).toBe('application/xml');
    expect(doc.nomeArquivo).toBe(`nfse-${CHAVE}.xml`);
  });

  it('AUTORIZADA sem XML gravado vira DadosPedidoCorrompidos (gerador nao e chamado)', async () => {
    const { documentos, gerador, caso } = cass('AUTORIZADA');
    await expect(
      caso.executar({
        escritorioId: ESCRITORIO,
        pedidoId: PEDIDO,
        tipo: 'XML',
      }),
    ).rejects.toThrow(DadosPedidoCorrompidos);
    await expect(
      caso.executar({
        escritorioId: ESCRITORIO,
        pedidoId: PEDIDO,
        tipo: 'PDF',
      }),
    ).rejects.toThrow(DadosPedidoCorrompidos);
    expect(gerador.chamadas).toHaveLength(0);
    expect(documentos.escritas).toHaveLength(0);
  });

  it('PDF gera do XML, grava e segunda leitura vem do cache', async () => {
    const { documentos, gerador, caso } = cass('AUTORIZADA');
    documentos.armazenamento.set(`${PEDIDO}:XML`, Buffer.from(XML_AUTORIZADO));

    const primeiro = await caso.executar({
      escritorioId: ESCRITORIO,
      pedidoId: PEDIDO,
      tipo: 'PDF',
    });
    expect(gerador.chamadas).toEqual([
      { xml: XML_AUTORIZADO, cancelada: false },
    ]);
    expect(documentos.escritas).toEqual([`${PEDIDO}:PDF`]);
    expect(primeiro.nomeArquivo).toBe(`danfse-${CHAVE}.pdf`);

    gerador.conteudo = Buffer.from('%PDF-outra-versao');
    const segundo = await caso.executar({
      escritorioId: ESCRITORIO,
      pedidoId: PEDIDO,
      tipo: 'PDF',
    });
    expect(gerador.chamadas).toHaveLength(1);
    expect(segundo.conteudo.toString()).toBe('%PDF-fake');
  });

  it('CANCELADA gera de novo com stc de cancelada e NAO grava por cima do PDF valido', async () => {
    const { documentos, gerador, caso } = cass('CANCELADA');
    await documentos.salvar(
      ESCRITORIO,
      PEDIDO,
      'XML',
      Buffer.from(XML_AUTORIZADO),
    );
    await documentos.salvar(
      ESCRITORIO,
      PEDIDO,
      'PDF',
      Buffer.from('%PDF-valido'),
    );

    const doc = await caso.executar({
      escritorioId: ESCRITORIO,
      pedidoId: PEDIDO,
      tipo: 'PDF',
    });
    expect(gerador.chamadas).toEqual([
      { xml: XML_AUTORIZADO, cancelada: true },
    ]);
    expect(doc.conteudo.toString()).toBe('%PDF-fake');
    expect(documentos.armazenamento.get(`${PEDIDO}:PDF`)?.toString()).toBe(
      '%PDF-valido',
    );
  });

  it('falha do gerador NAO grava nada e o pedido segue autorizacao intacta', async () => {
    const { documentos, gerador, caso } = cass('AUTORIZADA');
    documentos.armazenamento.set(`${PEDIDO}:XML`, Buffer.from(XML_AUTORIZADO));
    gerador.falhar = true;
    await expect(
      caso.executar({
        escritorioId: ESCRITORIO,
        pedidoId: PEDIDO,
        tipo: 'PDF',
      }),
    ).rejects.toThrow(GeracaoPdfFalhou);
    expect(documentos.escritas).toHaveLength(0);
  });

  it('chave fora do padrao vira nome de arquivo generico (nada de reflexo no nome)', async () => {
    const pedidosMalformados = {
      obterResumo: () =>
        Promise.resolve({
          ...resumo('AUTORIZADA'),
          chaveAcesso: `../../etc${'X'.repeat(60)}`,
        }),
    } as unknown as RepositorioPedidos;
    const documentos = new DocumentosFake();
    documentos.armazenamento.set(`${PEDIDO}:XML`, Buffer.from(XML_AUTORIZADO));
    const caso = new BaixarDocumento(
      pedidosMalformados,
      documentos,
      new GeradorFake(),
    );
    const doc = await caso.executar({
      escritorioId: ESCRITORIO,
      pedidoId: PEDIDO,
      tipo: 'XML',
    });
    expect(doc.nomeArquivo).toBe('nfse-documento.xml');
  });
});
