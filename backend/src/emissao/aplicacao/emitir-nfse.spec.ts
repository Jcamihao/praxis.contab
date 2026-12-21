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
  ChaveIdempotenciaInvalida,
  ClienteNaoEncontrado,
  IdempotencyKeyReutilizada,
  RegimeNaoSuportado,
} from '../dominio/erros';
import { EmitirNfse, type EntradaEmitirNfse } from './emitir-nfse';
import { SolicitarEmissao } from './solicitar-emissao';

const AGORA = new Date('2026-12-20T13:00:00Z');
const VALIDO_ATE = new Date('2030-01-01T00:00:00Z');
const MUNICIPIO = 3550308;
const CONFIG = { serie: '1', ambiente: 'PRODUCAO_RESTRITA' as const };
const OUTRO_CLIENTE = 'cliente-sem-regime-1';

type Cenario = {
  caso: EmitirNfse;
  clientes: LeitorClienteFalso;
  certificados: RepositorioCertificadosFalso;
  pedidos: RepositorioPedidosMemoria;
};

async function montarCenario(): Promise<Cenario> {
  const clientes = new LeitorClienteFalso();
  const certificados = new RepositorioCertificadosFalso();
  const pedidos = new RepositorioPedidosMemoria();
  clientes.cadastrar(ESCRITORIO_ID, CLIENTE_ID, CNPJ_PRESTADOR, {
    municipio: MUNICIPIO,
    crt: 1,
  });
  await certificados.salvar(
    ESCRITORIO_ID,
    CLIENTE_ID,
    certificadoCifradoTeste(CNPJ_PRESTADOR, VALIDO_ATE),
  );
  const solicitar = new SolicitarEmissao(
    clientes,
    certificados,
    pedidos,
    new CalculadorHashFalso(),
    new RelogioFalso(AGORA),
    CONFIG,
  );
  return {
    caso: new EmitirNfse(clientes, solicitar),
    clientes,
    certificados,
    pedidos,
  };
}

function entrada(
  sobrescrito: Partial<EntradaEmitirNfse> = {},
): EntradaEmitirNfse {
  const base = dadosNotaTeste();
  return {
    escritorioId: ESCRITORIO_ID,
    clienteId: CLIENTE_ID,
    chaveIdempotencia: 'chave-1',
    simples: 'MEI',
    servico: base.servico,
    competencia: base.competencia,
    ...sobrescrito,
  };
}

describe('EmitirNfse', () => {
  let cenario: Cenario;

  beforeEach(async () => {
    cenario = await montarCenario();
  });

  it('monta o prestador a partir do cliente (CNPJ e municipio do cadastro)', async () => {
    await cenario.caso.executar(entrada({ inscricaoMunicipal: '4455' }));

    expect(cenario.pedidos.todos()[0].dados.prestador).toEqual({
      cnpj: CNPJ_PRESTADOR,
      municipio: MUNICIPIO,
      inscricaoMunicipal: '4455',
      simples: 'MEI',
    });
  });

  it('ignora prestador vindo de fora: o CNPJ e o municipio sempre sao do cliente', async () => {
    const corpoHostil = {
      ...entrada(),
      prestador: { cnpj: '99999999000191', municipio: 1 },
    };

    await cenario.caso.executar(corpoHostil);

    const prestador = cenario.pedidos.todos()[0].dados.prestador;
    expect(prestador.cnpj).toBe(CNPJ_PRESTADOR);
    expect(prestador.municipio).toBe(MUNICIPIO);
  });

  it('cliente inexistente lanca ClienteNaoEncontrado e nao cria pedido', async () => {
    await expect(
      cenario.caso.executar(entrada({ clienteId: 'nao-existe' })),
    ).rejects.toBeInstanceOf(ClienteNaoEncontrado);
    expect(cenario.pedidos.todos()).toHaveLength(0);
  });

  it('cliente de outro escritorio e tratado como inexistente', async () => {
    await expect(
      cenario.caso.executar(entrada({ escritorioId: 'outro-escritorio' })),
    ).rejects.toBeInstanceOf(ClienteNaoEncontrado);
  });

  it.each([
    ['regime normal (CRT 3)', 3],
    ['lucro presumido (CRT 2)', 2],
  ])('%s lanca RegimeNaoSuportado e nao cria pedido', async (_nome, crt) => {
    cenario.clientes.cadastrar(ESCRITORIO_ID, OUTRO_CLIENTE, CNPJ_PRESTADOR, {
      crt,
    });

    await expect(
      cenario.caso.executar(entrada({ clienteId: OUTRO_CLIENTE })),
    ).rejects.toBeInstanceOf(RegimeNaoSuportado);
    expect(cenario.pedidos.todos()).toHaveLength(0);
  });

  it('repassa a chave de idempotencia e repetir devolve o mesmo pedido', async () => {
    const primeiro = await cenario.caso.executar(
      entrada({ chaveIdempotencia: 'chave-abc' }),
    );
    const segundo = await cenario.caso.executar(
      entrada({ chaveIdempotencia: 'chave-abc' }),
    );

    expect(cenario.pedidos.todos()[0].chaveIdempotencia).toBe('chave-abc');
    expect(segundo).toEqual({ ...primeiro, reaproveitado: true });
    expect(cenario.pedidos.todos()).toHaveLength(1);
  });

  it('mesma chave com outro corpo lanca IdempotencyKeyReutilizada', async () => {
    await cenario.caso.executar(entrada());

    await expect(
      cenario.caso.executar(entrada({ competencia: '2026-12-01' })),
    ).rejects.toBeInstanceOf(IdempotencyKeyReutilizada);
  });

  it('chave vazia lanca ChaveIdempotenciaInvalida', async () => {
    await expect(
      cenario.caso.executar(entrada({ chaveIdempotencia: '' })),
    ).rejects.toBeInstanceOf(ChaveIdempotenciaInvalida);
  });
});
