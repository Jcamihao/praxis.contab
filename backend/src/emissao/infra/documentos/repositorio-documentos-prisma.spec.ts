import { randomUUID } from 'crypto';
import {
  BancoEmissaoReal,
  type EscritorioReal,
} from '../../../../test/apoio/banco-real-emissao';
import { dadosNotaTeste } from '../../../../test/apoio/pedido-teste';
import { RepositorioPedidosPrisma } from '../persistencia/repositorio-pedidos-prisma';
import { RepositorioDocumentosPrisma } from './repositorio-documentos-prisma';

jest.setTimeout(60_000);

const banco = new BancoEmissaoReal();
const escritorios: EscritorioReal[] = [];

function repositorio(): RepositorioDocumentosPrisma {
  return new RepositorioDocumentosPrisma(banco.tenantApp);
}

async function novoEscritorio(): Promise<EscritorioReal> {
  const e = await banco.criarEscritorio();
  escritorios.push(e);
  return e;
}

async function novoPedido(e: EscritorioReal): Promise<string> {
  const pedidos = new RepositorioPedidosPrisma(banco.tenantApp, 120_000);
  const { pedido } = await pedidos.criarComNumero({
    escritorioId: e.id,
    clienteId: e.clienteId,
    chaveIdempotencia: `doc-${randomUUID()}`,
    hashCorpo: 'hash:documentos',
    dados: dadosNotaTeste(),
    serie: '1',
  });
  return pedido.id;
}

afterAll(async () => {
  for (const e of escritorios) await banco.apagarEscritorio(e);
  await banco.desconectar();
});

describe('RepositorioDocumentosPrisma', () => {
  it('grava XML e devolve o mesmo conteudo em binario', async () => {
    const e = await novoEscritorio();
    const pedidoId = await novoPedido(e);

    await repositorio().salvar(
      e.id,
      pedidoId,
      'XML',
      Buffer.from('<NFS-e>nota</NFS-e>'),
    );
    const obtido = await repositorio().obter(e.id, pedidoId, 'XML');
    expect(obtido?.toString('utf8')).toBe('<NFS-e>nota</NFS-e>');
  });

  it('obter de tipo ou pedido inexistente devolve null', async () => {
    const e = await novoEscritorio();
    const pedidoId = await novoPedido(e);
    expect(await repositorio().obter(e.id, pedidoId, 'PDF')).toBeNull();
    expect(
      await repositorio().obter(e.id, 'sem-esse-pedido', 'XML'),
    ).toBeNull();
  });

  it('gravar de novo cria versao e obter devolve a mais recente sem apagar a antiga', async () => {
    const e = await novoEscritorio();
    const pedidoId = await novoPedido(e);
    const repo = repositorio();

    await repo.salvar(e.id, pedidoId, 'PDF', Buffer.from('%PDF-v1'));
    await new Promise((r) => setTimeout(r, 10));
    await repo.salvar(e.id, pedidoId, 'PDF', Buffer.from('%PDF-v2'));

    const atual = await repo.obter(e.id, pedidoId, 'PDF');
    expect(atual?.toString()).toBe('%PDF-v2');
    const contagem = await banco.tenantApp.comEscritorio(e.id, (tx) =>
      tx.emissaoDocumento.count({ where: { pedidoId, tipo: 'PDF' } }),
    );
    expect(contagem).toBe(2);
  });

  it('escritorio estranho nao ve nem alcanca o documento (RLS + FK)', async () => {
    const dono = await novoEscritorio();
    const intruso = await novoEscritorio();
    const pedidoId = await novoPedido(dono);
    await repositorio().salvar(dono.id, pedidoId, 'XML', Buffer.from('<x/>'));

    expect(await repositorio().obter(intruso.id, pedidoId, 'XML')).toBeNull();
    await expect(
      repositorio().salvar(intruso.id, pedidoId, 'PDF', Buffer.from('%PDF')),
    ).rejects.toThrow();
  });
});
