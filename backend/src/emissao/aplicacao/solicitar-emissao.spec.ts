import { DpsInvalida } from '../dominio/dps';
import {
  CertificadoNaoCadastrado,
  CertificadoVencido,
  ChaveIdempotenciaInvalida,
  ClienteNaoEncontrado,
  IdempotencyKeyReutilizada,
  PrestadorDiferenteDoCliente,
} from '../dominio/erros';
import { CalculadorHashFalso } from '../../../test/apoio/calculador-hash-falso';
import { LeitorClienteFalso } from '../../../test/apoio/leitor-cliente-falso';
import { RelogioFalso } from '../../../test/apoio/relogio-falso';
import {
  certificadoCifradoTeste,
  RepositorioCertificadosFalso,
} from '../../../test/apoio/repositorio-certificados-falso';
import {
  CLIENTE_ID,
  CNPJ_PRESTADOR,
  dadosNotaTeste,
  ESCRITORIO_ID,
} from '../../../test/apoio/pedido-teste';
import { RepositorioPedidosMemoria } from '../../../test/apoio/repositorio-pedidos-memoria';
import {
  SolicitarEmissao,
  type EntradaSolicitarEmissao,
} from './solicitar-emissao';

const AGORA = new Date('2026-12-20T13:00:00Z');
const VALIDO_ATE = new Date('2030-01-01T00:00:00Z');
const CONFIG = { serie: '1', ambiente: 'PRODUCAO_RESTRITA' as const };

type Cenario = {
  caso: SolicitarEmissao;
  clientes: LeitorClienteFalso;
  certificados: RepositorioCertificadosFalso;
  pedidos: RepositorioPedidosMemoria;
};

async function montarCenario(): Promise<Cenario> {
  const clientes = new LeitorClienteFalso();
  const certificados = new RepositorioCertificadosFalso();
  const pedidos = new RepositorioPedidosMemoria();
  clientes.cadastrar(ESCRITORIO_ID, CLIENTE_ID, CNPJ_PRESTADOR);
  await certificados.salvar(
    ESCRITORIO_ID,
    CLIENTE_ID,
    certificadoCifradoTeste(CNPJ_PRESTADOR, VALIDO_ATE),
  );
  const caso = new SolicitarEmissao(
    clientes,
    certificados,
    pedidos,
    new CalculadorHashFalso(),
    new RelogioFalso(AGORA),
    CONFIG,
  );
  return { caso, clientes, certificados, pedidos };
}

function entrada(
  sobrescrito: Partial<EntradaSolicitarEmissao> = {},
): EntradaSolicitarEmissao {
  return {
    escritorioId: ESCRITORIO_ID,
    clienteId: CLIENTE_ID,
    chaveIdempotencia: 'chave-1',
    dados: dadosNotaTeste(),
    ...sobrescrito,
  };
}

describe('SolicitarEmissao', () => {
  let cenario: Cenario;

  beforeEach(async () => {
    cenario = await montarCenario();
  });

  it('cria um pedido PENDENTE com o numero 1 da serie', async () => {
    const resultado = await cenario.caso.executar(entrada());

    expect(resultado).toEqual({
      pedidoId: expect.any(String) as string,
      estado: 'PENDENTE',
      reaproveitado: false,
    });
    expect(cenario.pedidos.todos()[0].numeroDps).toBe(1);
  });

  it('mesma chave e mesmo corpo devolvem o pedido existente (reaproveitado) sem criar outro', async () => {
    const primeiro = await cenario.caso.executar(entrada());
    const segundo = await cenario.caso.executar(entrada());

    expect(segundo.pedidoId).toBe(primeiro.pedidoId);
    expect(segundo.reaproveitado).toBe(true);
    expect(cenario.pedidos.todos()).toHaveLength(1);
  });

  it('repeticao devolve o pedido existente mesmo com o certificado vencido depois', async () => {
    const primeiro = await cenario.caso.executar(entrada());
    await cenario.certificados.salvar(
      ESCRITORIO_ID,
      CLIENTE_ID,
      certificadoCifradoTeste(CNPJ_PRESTADOR, new Date('2026-12-19T00:00:00Z')),
    );

    const segundo = await cenario.caso.executar(entrada());

    expect(segundo).toEqual({ ...primeiro, reaproveitado: true });
  });

  it('mesma chave e mesmos dados para outro cliente lanca IDEMPOTENCY_KEY_REUTILIZADA', async () => {
    await cenario.caso.executar(entrada());
    cenario.clientes.cadastrar(ESCRITORIO_ID, 'outro-cliente', CNPJ_PRESTADOR);
    await cenario.certificados.salvar(
      ESCRITORIO_ID,
      'outro-cliente',
      certificadoCifradoTeste(CNPJ_PRESTADOR, VALIDO_ATE),
    );

    await expect(
      cenario.caso.executar(entrada({ clienteId: 'outro-cliente' })),
    ).rejects.toBeInstanceOf(IdempotencyKeyReutilizada);
    expect(cenario.pedidos.todos()).toHaveLength(1);
  });

  it('mesma chave com corpo diferente lanca IDEMPOTENCY_KEY_REUTILIZADA e nao cria pedido', async () => {
    await cenario.caso.executar(entrada());
    const corpoDiferente = {
      ...dadosNotaTeste(),
      competencia: '2026-12-19',
    };

    await expect(
      cenario.caso.executar(entrada({ dados: corpoDiferente })),
    ).rejects.toBeInstanceOf(IdempotencyKeyReutilizada);
    expect(cenario.pedidos.todos()).toHaveLength(1);
  });

  it('chaves diferentes geram pedidos com numeros consecutivos', async () => {
    await cenario.caso.executar(entrada({ chaveIdempotencia: 'chave-a' }));
    await cenario.caso.executar(entrada({ chaveIdempotencia: 'chave-b' }));

    expect(cenario.pedidos.todos().map((p) => p.numeroDps)).toEqual([1, 2]);
  });

  it('duas chamadas simultaneas com a mesma chave geram um pedido e um numero', async () => {
    const [a, b] = await Promise.all([
      cenario.caso.executar(entrada()),
      cenario.caso.executar(entrada()),
    ]);

    expect(a.pedidoId).toBe(b.pedidoId);
    expect(a.reaproveitado !== b.reaproveitado).toBe(true);
    expect(cenario.pedidos.todos().map((p) => p.numeroDps)).toEqual([1]);
  });

  it('cliente inexistente lanca CLIENTE_NAO_ENCONTRADO', async () => {
    await expect(
      cenario.caso.executar(entrada({ clienteId: 'cliente-fantasma' })),
    ).rejects.toBeInstanceOf(ClienteNaoEncontrado);
    expect(cenario.pedidos.todos()).toHaveLength(0);
  });

  it('CNPJ do prestador diferente do cliente autenticado lanca PRESTADOR_DIFERENTE_DO_CLIENTE', async () => {
    const dadosDeOutro = {
      ...dadosNotaTeste(),
      prestador: { ...dadosNotaTeste().prestador, cnpj: '99999999000199' },
    };

    await expect(
      cenario.caso.executar(entrada({ dados: dadosDeOutro })),
    ).rejects.toBeInstanceOf(PrestadorDiferenteDoCliente);
    expect(cenario.pedidos.todos()).toHaveLength(0);
  });

  it('cliente sem certificado lanca CERTIFICADO_NAO_CADASTRADO', async () => {
    cenario.clientes.cadastrar(ESCRITORIO_ID, 'cliente-2', CNPJ_PRESTADOR);

    await expect(
      cenario.caso.executar(entrada({ clienteId: 'cliente-2' })),
    ).rejects.toBeInstanceOf(CertificadoNaoCadastrado);
  });

  it('certificado vencido na data do relogio lanca CERTIFICADO_VENCIDO', async () => {
    await cenario.certificados.salvar(
      ESCRITORIO_ID,
      CLIENTE_ID,
      certificadoCifradoTeste(CNPJ_PRESTADOR, new Date('2026-12-19T00:00:00Z')),
    );

    await expect(cenario.caso.executar(entrada())).rejects.toBeInstanceOf(
      CertificadoVencido,
    );
  });

  it('dados invalidos falham cedo e NAO queimam numero', async () => {
    const semDescricao = {
      ...dadosNotaTeste(),
      servico: { ...dadosNotaTeste().servico, descricao: '' },
    };

    await expect(
      cenario.caso.executar(entrada({ dados: semDescricao })),
    ).rejects.toBeInstanceOf(DpsInvalida);

    await cenario.caso.executar(entrada());
    expect(cenario.pedidos.todos().map((p) => p.numeroDps)).toEqual([1]);
  });

  it('numero reservado se perde quando a criacao falha depois da reserva', async () => {
    cenario.pedidos.falharNaProximaCriacaoAposReserva();
    await expect(cenario.caso.executar(entrada())).rejects.toThrow();

    await cenario.caso.executar(entrada({ chaveIdempotencia: 'chave-2' }));

    expect(cenario.pedidos.todos().map((p) => p.numeroDps)).toEqual([2]);
  });

  it.each(['', 'com espaco', 'acento-ç', 'a'.repeat(129)])(
    'chave de idempotencia %p e invalida',
    async (chave) => {
      await expect(
        cenario.caso.executar(entrada({ chaveIdempotencia: chave })),
      ).rejects.toBeInstanceOf(ChaveIdempotenciaInvalida);
      expect(cenario.pedidos.todos()).toHaveLength(0);
    },
  );
});
