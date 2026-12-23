import {
  ChaveIdempotenciaInvalida,
  IdempotencyKeyReutilizada,
  PedidoNaoCancelavel,
  PedidoNaoEncontrado,
} from '../dominio/erros';
import { CancelamentoInvalido } from '../dominio/cancelamento';
import type { EstadoPedido } from '../dominio/estado-pedido';
import { CalculadorHashFalso } from '../../../test/apoio/calculador-hash-falso';
import {
  CHAVE_ACESSO_TESTE,
  pedidoTeste,
} from '../../../test/apoio/pedido-teste';
import { RegistroChamadas } from '../../../test/apoio/registro-chamadas';
import { RelogioFalso } from '../../../test/apoio/relogio-falso';
import { RepositorioPedidosMemoria } from '../../../test/apoio/repositorio-pedidos-memoria';
import {
  SolicitarCancelamento,
  type EntradaSolicitarCancelamento,
} from './solicitar-cancelamento';

const AGORA = new Date('2026-12-22T12:00:00Z');
const DIA = 24 * 60 * 60 * 1000;
const PEDIDO_ID = 'pedido-1';
const JUSTIFICATIVA = 'Servico nao prestado, pedido retirado pelo tomador';

type Cenario = {
  caso: SolicitarCancelamento;
  repo: RepositorioPedidosMemoria;
  registro: RegistroChamadas;
  relogio: RelogioFalso;
};

function cenario(
  estado: EstadoPedido = 'AUTORIZADA',
  config: { prazoDias: number | null } = { prazoDias: null },
  sobrescrito: Record<string, unknown> = {},
): Cenario {
  const registro = new RegistroChamadas();
  const repo = new RepositorioPedidosMemoria(registro, () => AGORA);
  const relogio = new RelogioFalso(AGORA);
  repo.inserir(
    pedidoTeste({
      id: PEDIDO_ID,
      estado,
      chaveAcesso: estado === 'PENDENTE' ? null : CHAVE_ACESSO_TESTE,
      ...sobrescrito,
    }),
  );
  const caso = new SolicitarCancelamento(
    repo,
    new CalculadorHashFalso(),
    relogio,
    config,
  );
  return { caso, repo, registro, relogio };
}

function entrada(
  sobrescrito: Partial<EntradaSolicitarCancelamento> = {},
): EntradaSolicitarCancelamento {
  return {
    escritorioId: 'escritorio-1',
    pedidoId: PEDIDO_ID,
    chaveIdempotencia: 'cancelamento-1',
    motivoCodigo: '2',
    justificativa: JUSTIFICATIVA,
    ...sobrescrito,
  };
}

async function pedidoAtual({ repo }: Cenario) {
  const pedido = await repo.obter('escritorio-1', PEDIDO_ID);
  if (pedido === null) throw new Error('pedido sumiu do repositorio');
  return pedido;
}

describe('SolicitarCancelamento', () => {
  it('nota autorizada passa a CANCELANDO e guarda o pedido de cancelamento', async () => {
    const c = cenario();

    const resultado = await c.caso.executar(entrada());

    expect(resultado).toEqual({ estado: 'CANCELANDO' });
    const pedido = await pedidoAtual(c);
    expect(pedido.estado).toBe('CANCELANDO');
    expect(pedido.cancelamento).toEqual({
      chaveIdempotencia: 'cancelamento-1',
      hashCorpo: `hash:${PEDIDO_ID}\nmotivoCodigo=2\njustificativa=${JUSTIFICATIVA}`,
      motivoCodigo: '2',
      justificativa: JUSTIFICATIVA,
    });
  });

  it('pedido inexistente nao vira nada', async () => {
    const c = cenario();

    await expect(
      c.caso.executar(entrada({ pedidoId: 'nao-existe' })),
    ).rejects.toBeInstanceOf(PedidoNaoEncontrado);
  });

  it('nota nao autorizada (PENDENTE) nao cancela e nao transita', async () => {
    const c = cenario('PENDENTE');

    await expect(c.caso.executar(entrada())).rejects.toBeInstanceOf(
      PedidoNaoCancelavel,
    );
    expect(c.registro.ver()).toEqual([]);
  });

  it('nota ja cancelada recusa mesmo com outra chave', async () => {
    const c = cenario('CANCELADA');

    await expect(c.caso.executar(entrada())).rejects.toBeInstanceOf(
      PedidoNaoCancelavel,
    );
    expect(c.registro.ver()).toEqual([]);
  });

  it('cancelamento em andamento recusa outra chave', async () => {
    const c = cenario();
    await c.caso.executar(entrada());

    await expect(
      c.caso.executar(entrada({ chaveIdempotencia: 'cancelamento-2' })),
    ).rejects.toBeInstanceOf(PedidoNaoCancelavel);
    expect(c.registro.ver()).toEqual(['transitar:CANCELANDO']);
  });

  it('repeticao com a mesma chave nao registra duas vezes', async () => {
    const c = cenario();
    const primeiro = await c.caso.executar(entrada());

    const segundo = await c.caso.executar(entrada());

    expect(segundo).toEqual(primeiro);
    expect(c.registro.ver()).toEqual(['transitar:CANCELANDO']);
    const pedido = await pedidoAtual(c);
    expect(pedido.cancelamento?.chaveIdempotencia).toBe('cancelamento-1');
  });

  it('mesma chave com corpo diferente e conflito 409', async () => {
    const c = cenario();
    await c.caso.executar(entrada());

    await expect(
      c.caso.executar(entrada({ motivoCodigo: '1' })),
    ).rejects.toBeInstanceOf(IdempotencyKeyReutilizada);
  });

  it('mesma chave depois do cancelamento concluido devolve CANCELADA', async () => {
    const c = cenario();
    await c.caso.executar(entrada());
    c.repo.mudarEstadoDireto(PEDIDO_ID, 'CANCELADA');

    await expect(c.caso.executar(entrada())).resolves.toEqual({
      estado: 'CANCELADA',
    });
  });

  it('nota sem chave de acesso recusa antes de transitar', async () => {
    const c = cenario();
    c.repo.mudarEstadoDireto(PEDIDO_ID, 'AUTORIZADA');
    const semChave = await pedidoAtual(c);
    c.repo.inserir({ ...semChave, chaveAcesso: null });

    await expect(c.caso.executar(entrada())).rejects.toBeInstanceOf(
      PedidoNaoCancelavel,
    );
  });

  it('prazo configurado recusa depois do prazo, sem transitar', async () => {
    const c = cenario('AUTORIZADA', { prazoDias: 10 });
    c.relogio.avancar(11 * DIA);

    await expect(c.caso.executar(entrada())).rejects.toBeInstanceOf(
      PedidoNaoCancelavel,
    );
    expect(c.registro.ver()).toEqual([]);
  });

  it('prazo configurado aceita dentro do prazo', async () => {
    const c = cenario('AUTORIZADA', { prazoDias: 10 });
    c.relogio.avancar(9 * DIA);

    await expect(c.caso.executar(entrada())).resolves.toEqual({
      estado: 'CANCELANDO',
    });
  });

  it('prazo nao configurado (padrao): a Sefin decide, nao cortamos aqui', async () => {
    const c = cenario('AUTORIZADA', { prazoDias: null });
    c.relogio.avancar(400 * DIA);

    await expect(c.caso.executar(entrada())).resolves.toEqual({
      estado: 'CANCELANDO',
    });
  });

  it('chave de idempotencia vazia recusa antes de tocar no pedido', async () => {
    const c = cenario();

    await expect(
      c.caso.executar(entrada({ chaveIdempotencia: '' })),
    ).rejects.toBeInstanceOf(ChaveIdempotenciaInvalida);
    expect(c.registro.ver()).toEqual([]);
  });

  it('motivo fora de 1, 2 e 9 recusa sem transitar', async () => {
    const c = cenario();

    await expect(
      c.caso.executar(entrada({ motivoCodigo: '3' })),
    ).rejects.toBeInstanceOf(CancelamentoInvalido);
    expect(c.registro.ver()).toEqual([]);
  });

  it('justificativa curta recusa sem transitar', async () => {
    const c = cenario();

    await expect(
      c.caso.executar(entrada({ justificativa: 'curta demais' })),
    ).rejects.toBeInstanceOf(CancelamentoInvalido);
    expect(c.registro.ver()).toEqual([]);
  });
});
