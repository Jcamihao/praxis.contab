import type { Prisma } from '@prisma/client';
import {
  BancoEmissaoReal,
  type EscritorioReal,
} from '../../test/apoio/banco-real-emissao';
import { CNPJ_PRESTADOR, dadosNotaTeste } from '../../test/apoio/pedido-teste';
import { ClienteSefinFalso } from '../../test/apoio/cliente-sefin-falso';
import { MontadorDpsFalso } from '../../test/apoio/montador-dps-falso';
import { MontadorEventoFalso } from '../../test/apoio/montador-evento-falso';
import { EntregaConferenciaFalso } from '../../test/apoio/entrega-conferencia-falsa';
import { ValidadorXsdFalso } from '../../test/apoio/validador-xsd-falso';
import { AssinadorXmlFalso } from '../../test/apoio/assinador-xml-falso';
import { RegistroChamadas } from '../../test/apoio/registro-chamadas';
import { RelogioFalso } from '../../test/apoio/relogio-falso';
import { LeitorClienteFalso } from '../../test/apoio/leitor-cliente-falso';
import {
  RepositorioCertificadosFalso,
  certificadoCifradoTeste,
} from '../../test/apoio/repositorio-certificados-falso';
import { TenantPrismaService } from '../prisma';
import { SolicitarEmissao } from './aplicacao/solicitar-emissao';
import { ProcessarPedido } from './aplicacao/processar-pedido';
import { CalculadorHashSha256 } from './infra/hash/calculador-hash-sha256';
import { RepositorioPedidosPrisma } from './infra/persistencia/repositorio-pedidos-prisma';
import { LacoEmissao } from './infra/worker/laco-emissao';

jest.setTimeout(60000);

const AGORA = new Date('2026-12-21T12:00:00.000Z');
const UMA_HORA = 60 * 60 * 1000;
const LEASE_MS = 120_000;
const BLOQUEIO_MS = 300_000;
const MAXIMO_LOCAIS = 5;

const banco = new BancoEmissaoReal();
const escritorios: EscritorioReal[] = [];

// Conta transacoes abertas: o envio para a Sefin nunca pode acontecer dentro de uma delas.
class TenantContado extends TenantPrismaService {
  abertas = 0;

  override async comEscritorio<T>(
    escritorioId: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    this.abertas++;
    try {
      return await super.comEscritorio<T>(escritorioId, fn);
    } finally {
      this.abertas--;
    }
  }

  override async comModoWorker<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    this.abertas++;
    try {
      return await super.comModoWorker<T>(fn);
    } finally {
      this.abertas--;
    }
  }
}

// Sefin falsa que registra quantas transacoes estavam abertas no instante do envio.
class SefinVigiada extends ClienteSefinFalso {
  abertasNoEnvio: number[] = [];

  constructor(
    registro: RegistroChamadas,
    private readonly tenant: TenantContado,
  ) {
    super(registro);
  }

  override enviarDps(): ReturnType<ClienteSefinFalso['enviarDps']> {
    this.abertasNoEnvio.push(this.tenant.abertas);
    return super.enviarDps();
  }
}

type Montagem = {
  relogio: RelogioFalso;
  registro: RegistroChamadas;
  sefin: SefinVigiada;
  tenant: TenantContado;
  solicitar: SolicitarEmissao;
  novoLaco: () => LacoEmissao;
  pedidos: RepositorioPedidosPrisma;
  entrega: EntregaConferenciaFalso;
};

async function novoEscritorioComCertificado(): Promise<EscritorioReal> {
  const e = await banco.criarEscritorio();
  escritorios.push(e);
  return e;
}

function montar(
  clientes: LeitorClienteFalso,
  certificados: RepositorioCertificadosFalso,
): Montagem {
  const relogio = new RelogioFalso(AGORA);
  const registro = new RegistroChamadas();
  const tenant = new TenantContado(banco.app);
  const pedidos = new RepositorioPedidosPrisma(tenant, LEASE_MS);
  const sefin = new SefinVigiada(registro, tenant);
  const entrega = new EntregaConferenciaFalso();
  const processar = new ProcessarPedido(
    pedidos,
    new MontadorDpsFalso(registro),
    new MontadorEventoFalso(registro),
    new ValidadorXsdFalso(registro),
    new ValidadorXsdFalso(registro),
    new AssinadorXmlFalso(registro),
    sefin,
    relogio,
    entrega,
    {
      ambiente: 'PRODUCAO_RESTRITA',
      bloqueioMs: BLOQUEIO_MS,
      maximoTentativasLocais: MAXIMO_LOCAIS,
    },
  );
  const solicitar = new SolicitarEmissao(
    clientes,
    certificados,
    pedidos,
    new CalculadorHashSha256(),
    relogio,
    {
      serie: '1',
      ambiente: 'PRODUCAO_RESTRITA',
    },
  );
  return {
    relogio,
    registro,
    sefin,
    tenant,
    solicitar,
    pedidos,
    entrega,
    novoLaco: () =>
      new LacoEmissao(pedidos, processar, relogio, {
        ligado: false,
        intervaloMs: 1000,
      }),
  };
}

// Prepara escritorio com cliente e certificado vigente, como o cadastro faria.
async function preparar(): Promise<{
  e: EscritorioReal;
  clientes: LeitorClienteFalso;
  certificados: RepositorioCertificadosFalso;
}> {
  const e = await novoEscritorioComCertificado();
  const clientes = new LeitorClienteFalso();
  clientes.cadastrar(e.id, e.clienteId, CNPJ_PRESTADOR);
  const certificados = new RepositorioCertificadosFalso();
  await certificados.salvar(
    e.id,
    e.clienteId,
    certificadoCifradoTeste(CNPJ_PRESTADOR, new Date('2030-01-01T00:00:00Z')),
  );
  return { e, clientes, certificados };
}

async function pedidoDe(e: EscritorioReal, id: string) {
  const pedido = await banco.tenantApp.comEscritorio(e.id, (tx) =>
    tx.emissaoPedido.findFirst({ where: { id, escritorioId: e.id } }),
  );
  if (pedido === null) throw new Error('pedido de teste sumiu');
  return pedido;
}

async function documentosDe(e: EscritorioReal, pedidoId: string) {
  return banco.tenantApp.comEscritorio(e.id, (tx) =>
    tx.emissaoDocumento.findMany({ where: { pedidoId } }),
  );
}

async function passosAte(laco: LacoEmissao): Promise<void> {
  while (await laco.rodarUmPasso()) {
    // cada passo processa um pedido reivindicado
  }
}

afterAll(async () => {
  for (const e of escritorios) await banco.apagarEscritorio(e);
  await banco.desconectar();
});

beforeEach(async () => {
  await banco.drenarElegiveis();
});

describe('fluxo completo: solicitar, processar e gravar XML', () => {
  it('SolicitarEmissao -> rodarUmPasso ate esvaziar -> AUTORIZADA com XML gravado', async () => {
    const { e, clientes, certificados } = await preparar();
    const m = montar(clientes, certificados);
    m.sefin.respondeEnvio({
      tipo: 'AUTORIZADA',
      chaveAcesso: 'chave-1',
      xml: '<nfse/>',
    });

    const { pedidoId } = await m.solicitar.executar({
      escritorioId: e.id,
      clienteId: e.clienteId,
      chaveIdempotencia: 'fluxo-1',
      dados: dadosNotaTeste(),
    });
    await passosAte(m.novoLaco());

    const pedido = await pedidoDe(e, pedidoId);
    expect(pedido.estado).toBe('AUTORIZADA');
    const docs = await documentosDe(e, pedidoId);
    expect(docs.map((d) => d.tipo)).toEqual(['XML']);
    expect(Buffer.from(docs[0].conteudo).toString('utf8')).toBe('<nfse/>');
    // A nota autorizada foi entregue a Conferencia com o mesmo XML gravado.
    expect(m.entrega.entregas).toEqual([
      {
        escritorioId: e.id,
        clienteId: e.clienteId,
        xmlAutorizado: '<nfse/>',
      },
    ]);
  });

  it('Sefin INCERTA -> consulta -> AUTORIZADA com XML da consulta', async () => {
    const { e, clientes, certificados } = await preparar();
    const m = montar(clientes, certificados);
    const { pedidoId } = await m.solicitar.executar({
      escritorioId: e.id,
      clienteId: e.clienteId,
      chaveIdempotencia: 'fluxo-incerta',
      dados: dadosNotaTeste(),
    });
    const laco = m.novoLaco();
    await laco.rodarUmPasso();
    expect((await pedidoDe(e, pedidoId)).estado).toBe('INCERTA');

    m.sefin.respondeConsulta({
      existe: true,
      chaveAcesso: 'chave-consultada',
      xml: '<nfse-consultada/>',
    });
    m.relogio.avancar(UMA_HORA);
    await laco.rodarUmPasso();

    expect((await pedidoDe(e, pedidoId)).estado).toBe('AUTORIZADA');
    const docs = await documentosDe(e, pedidoId);
    expect(Buffer.from(docs[0].conteudo).toString('utf8')).toBe(
      '<nfse-consultada/>',
    );
    expect(m.entrega.entregas).toEqual([
      {
        escritorioId: e.id,
        clienteId: e.clienteId,
        xmlAutorizado: '<nfse-consultada/>',
      },
    ]);
  });

  it('processo caiu com pedido ENVIANDO e bloqueio expirado: vira INCERTA e a Sefin nao recebe envio', async () => {
    const { e, clientes, certificados } = await preparar();
    const m = montar(clientes, certificados);
    const id = await banco.criarPedido(e, {
      estado: 'ENVIANDO',
      bloqueadoAte: new Date(AGORA.getTime() - 1000),
    });

    await m.novoLaco().rodarUmPasso();

    expect((await pedidoDe(e, id)).estado).toBe('INCERTA');
    expect(m.registro.ver()).not.toContain('enviar');
    expect(m.sefin.abertasNoEnvio).toEqual([]);
  });

  it('envio acontece sem transacao aberta (contador no instante do enviarDps)', async () => {
    const { e, clientes, certificados } = await preparar();
    const m = montar(clientes, certificados);
    m.sefin.respondeEnvio({
      tipo: 'AUTORIZADA',
      chaveAcesso: 'chave-2',
      xml: '<nfse/>',
    });
    await m.solicitar.executar({
      escritorioId: e.id,
      clienteId: e.clienteId,
      chaveIdempotencia: 'sem-io',
      dados: dadosNotaTeste(),
    });

    await passosAte(m.novoLaco());

    expect(m.sefin.abertasNoEnvio).toEqual([0]);
  });
});

describe('fluxo de cancelamento: CANCELANDO ate CANCELADA', () => {
  const REGISTRADO = {
    chaveIdempotencia: 'fluxo-cancelamento-1',
    hashCorpo: 'hash:fluxo',
    motivoCodigo: '2' as const,
    justificativa: 'Servico nao prestado, pedido retirado pelo tomador',
  };

  async function pedidoCancelando(e: EscritorioReal): Promise<string> {
    return banco.criarPedido(e, {
      estado: 'CANCELANDO',
      chaveAcesso: '0'.repeat(45) + 'ABCD9',
      cancelamento: REGISTRADO,
    });
  }

  it('worker pega o CANCELANDO (mesma fila da emissao), envia e conclui com documento', async () => {
    const { e, clientes, certificados } = await preparar();
    const m = montar(clientes, certificados);
    const id = await pedidoCancelando(e);
    m.sefin.respondeEvento({ tipo: 'ACEITO', xml: '<evento-oficial/>' });

    await passosAte(m.novoLaco());

    expect((await pedidoDe(e, id)).estado).toBe('CANCELADA');
    const docs = await documentosDe(e, id);
    expect(docs.map((d) => d.tipo)).toEqual(['EVENTO_CANCELAMENTO']);
    expect(Buffer.from(docs[0].conteudo).toString('utf8')).toBe(
      '<evento-oficial/>',
    );
    expect(m.registro.ver().filter((v) => v === 'enviar-evento')).toHaveLength(
      1,
    );
  });

  it('timeout no evento: segue CANCELANDO e, na volta, consulta antes de reenviar', async () => {
    const { e, clientes, certificados } = await preparar();
    const m = montar(clientes, certificados);
    const id = await pedidoCancelando(e);
    m.sefin.falhaEvento(new Error('timeout de rede'));

    await passosAte(m.novoLaco());

    const depoisDoTimeout = await pedidoDe(e, id);
    expect(depoisDoTimeout.estado).toBe('CANCELANDO');
    expect(Number(depoisDoTimeout.tentativas)).toBe(1);

    m.sefin.respondeConsultaEvento(true);
    m.relogio.avancar(UMA_HORA);
    await passosAte(m.novoLaco());

    expect((await pedidoDe(e, id)).estado).toBe('CANCELADA');
    const registro = m.registro.ver();
    expect(registro.slice(-2)).toEqual(['enviar-evento', 'consultar-evento']);
    expect(registro.filter((v) => v === 'enviar-evento')).toHaveLength(1);
    expect(await documentosDe(e, id)).toHaveLength(0);
  });

  it('rejeicao da Sefin: nota volta para AUTORIZADA com o motivo, sem documento', async () => {
    const { e, clientes, certificados } = await preparar();
    const m = montar(clientes, certificados);
    const id = await pedidoCancelando(e);
    m.sefin.respondeEvento({
      tipo: 'REJEITADO',
      motivos: ['E0822: fora do prazo do municipio'],
    });

    await passosAte(m.novoLaco());

    const pedido = await pedidoDe(e, id);
    expect(pedido.estado).toBe('AUTORIZADA');
    expect(pedido.motivos).toEqual(['E0822: fora do prazo do municipio']);
    expect(await documentosDe(e, id)).toHaveLength(0);
  });
});

describe('dois workers concorrentes', () => {
  it('cada pedido e enviado UMA vez e termina AUTORIZADA com 1 XML', async () => {
    const { e, clientes, certificados } = await preparar();
    const m = montar(clientes, certificados);
    m.sefin.respondeEnvio({
      tipo: 'AUTORIZADA',
      chaveAcesso: 'chave-3',
      xml: '<nfse/>',
    });
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) {
      ids.push(
        (
          await m.solicitar.executar({
            escritorioId: e.id,
            clienteId: e.clienteId,
            chaveIdempotencia: `concorrente-${i}`,
            dados: dadosNotaTeste(),
          })
        ).pedidoId,
      );
    }

    await Promise.all([passosAte(m.novoLaco()), passosAte(m.novoLaco())]);

    expect(
      m.registro.ver().filter((evento) => evento === 'enviar'),
    ).toHaveLength(6);
    for (const id of ids) {
      expect((await pedidoDe(e, id)).estado).toBe('AUTORIZADA');
      expect(await documentosDe(e, id)).toHaveLength(1);
    }
  });
});
