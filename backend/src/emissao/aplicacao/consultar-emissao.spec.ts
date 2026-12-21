import {
  pedidoTeste,
  ESCRITORIO_ID,
  CLIENTE_ID,
} from '../../../test/apoio/pedido-teste';
import { RepositorioPedidosMemoria } from '../../../test/apoio/repositorio-pedidos-memoria';
import { PedidoNaoEncontrado } from '../dominio/erros';
import { ConsultarEmissao } from './consultar-emissao';

const AGORA = new Date('2026-12-20T13:00:00Z');
const OUTRO_ESCRITORIO = 'escritorio-2';

function montar(): {
  caso: ConsultarEmissao;
  pedidos: RepositorioPedidosMemoria;
} {
  const pedidos = new RepositorioPedidosMemoria(undefined, () => AGORA);
  return { caso: new ConsultarEmissao(pedidos), pedidos };
}

describe('ConsultarEmissao', () => {
  it('obter devolve so o resumo, sem dados nem XML', async () => {
    const { caso, pedidos } = montar();
    pedidos.inserir(pedidoTeste({ id: 'p-1' }));

    const resumo = await caso.obter(ESCRITORIO_ID, 'p-1');

    expect(Object.keys(resumo).sort()).toEqual([
      'atualizadoEm',
      'chaveAcesso',
      'clienteId',
      'criadoEm',
      'estado',
      'id',
      'motivos',
      'numeroDps',
      'serie',
    ]);
    expect(resumo.criadoEm).toEqual(AGORA);
  });

  it('pedido de outro escritorio e inexistente dao o mesmo erro', async () => {
    const { caso, pedidos } = montar();
    pedidos.inserir(pedidoTeste({ id: 'p-1' }));

    await expect(caso.obter(OUTRO_ESCRITORIO, 'p-1')).rejects.toBeInstanceOf(
      PedidoNaoEncontrado,
    );
    await expect(
      caso.obter(ESCRITORIO_ID, 'nao-existe'),
    ).rejects.toBeInstanceOf(PedidoNaoEncontrado);
  });

  it('listar filtra por cliente e nunca mostra outro escritorio', async () => {
    const { caso, pedidos } = montar();
    pedidos.inserir(pedidoTeste({ id: 'p-1' }));
    pedidos.inserir(pedidoTeste({ id: 'p-2', clienteId: 'cliente-2' }));
    pedidos.inserir(pedidoTeste({ id: 'p-3', escritorioId: OUTRO_ESCRITORIO }));

    const todos = await caso.listar(ESCRITORIO_ID, { limite: 20 });
    const deUm = await caso.listar(ESCRITORIO_ID, {
      clienteId: CLIENTE_ID,
      limite: 20,
    });

    expect(todos.itens.map((i) => i.id).sort()).toEqual(['p-1', 'p-2']);
    expect(deUm.itens.map((i) => i.id)).toEqual(['p-1']);
  });

  it('paginacao de 25 pedidos criados no mesmo instante: sem repeticao nem lacuna', async () => {
    const { caso, pedidos } = montar();
    for (let n = 1; n <= 25; n++)
      pedidos.inserir(pedidoTeste({ id: `p-${n}` }));

    const referencia = await caso.listar(ESCRITORIO_ID, { limite: 100 });
    const paginas: string[] = [];
    let cursor: string | undefined;
    do {
      const pagina = await caso.listar(ESCRITORIO_ID, { cursor, limite: 10 });
      paginas.push(...pagina.itens.map((i) => i.id));
      cursor = pagina.proximoCursor ?? undefined;
    } while (cursor !== undefined);

    expect(referencia.itens).toHaveLength(25);
    expect(paginas).toEqual(referencia.itens.map((i) => i.id));
    expect(new Set(paginas).size).toBe(25);
  });
});
