import { DpsInvalida } from '../dominio/dps';
import {
  AssinaturaFalhou,
  PedidoNaoEncontrado,
  SefinIndisponivel,
} from '../dominio/erros';
import type { ResultadoEnvio } from '../dominio/portas/cliente-sefin';
import type { Pedido } from '../dominio/pedido';
import { AssinadorXmlFalso } from '../../../test/apoio/assinador-xml-falso';
import { ClienteSefinFalso } from '../../../test/apoio/cliente-sefin-falso';
import { MontadorDpsFalso } from '../../../test/apoio/montador-dps-falso';
import { MontadorEventoFalso } from '../../../test/apoio/montador-evento-falso';
import { EntregaConferenciaFalso } from '../../../test/apoio/entrega-conferencia-falsa';
import { pedidoTeste, ESCRITORIO_ID } from '../../../test/apoio/pedido-teste';
import { RegistroChamadas } from '../../../test/apoio/registro-chamadas';
import { RelogioFalso } from '../../../test/apoio/relogio-falso';
import { RepositorioPedidosMemoria } from '../../../test/apoio/repositorio-pedidos-memoria';
import { ValidadorXsdFalso } from '../../../test/apoio/validador-xsd-falso';
import { ProcessarPedido } from './processar-pedido';

const AGORA = new Date('2026-12-20T13:00:00Z');
const ID = 'pedido-1';
const CHAVE = '35261211111111000111550010000000011000000011';
const UM_MINUTO = 60_000;
const DUAS_HORAS = 2 * 3_600_000;
const CONFIG = {
  ambiente: 'PRODUCAO_RESTRITA' as const,
  bloqueioMs: UM_MINUTO,
  maximoTentativasLocais: 3,
};
const AUTORIZADA: ResultadoEnvio = {
  tipo: 'AUTORIZADA',
  chaveAcesso: CHAVE,
  xml: 'xml-autorizado',
};

type Cenario = {
  caso: ProcessarPedido;
  registro: RegistroChamadas;
  repo: RepositorioPedidosMemoria;
  montador: MontadorDpsFalso;
  validador: ValidadorXsdFalso;
  assinador: AssinadorXmlFalso;
  sefin: ClienteSefinFalso;
  relogio: RelogioFalso;
  entrega: EntregaConferenciaFalso;
};

function montarCenario(
  sobrescrito: Partial<Pedido> = {},
  entrega = new EntregaConferenciaFalso(),
): Cenario {
  const registro = new RegistroChamadas();
  const repo = new RepositorioPedidosMemoria(registro);
  const montador = new MontadorDpsFalso(registro);
  const validador = new ValidadorXsdFalso(registro);
  const assinador = new AssinadorXmlFalso(registro);
  const sefin = new ClienteSefinFalso(registro);
  const relogio = new RelogioFalso(AGORA);
  repo.inserir(pedidoTeste(sobrescrito));
  const caso = new ProcessarPedido(
    repo,
    montador,
    new MontadorEventoFalso(new RegistroChamadas()),
    validador,
    new ValidadorXsdFalso(new RegistroChamadas()),
    assinador,
    sefin,
    relogio,
    entrega,
    CONFIG,
  );
  return {
    caso,
    registro,
    repo,
    montador,
    validador,
    assinador,
    sefin,
    relogio,
    entrega,
  };
}

async function executar(cenario: Cenario, pedidoId = ID): Promise<void> {
  await cenario.caso.executar({ escritorioId: ESCRITORIO_ID, pedidoId });
}

function pedidoDe(cenario: Cenario): Pedido {
  const pedido = cenario.repo.todos().find((p) => p.id === ID);
  if (pedido === undefined) throw new Error('pedido de teste ausente');
  return pedido;
}

function somaMs(data: Date, ms: number): number {
  return data.getTime() + ms;
}

describe('ProcessarPedido', () => {
  it('PENDENTE autorizada: monta, valida e assina antes de ENVIANDO; envia depois; grava AUTORIZADA', async () => {
    const c = montarCenario();
    c.sefin.respondeEnvio(AUTORIZADA);

    await executar(c);

    const pedido = pedidoDe(c);
    expect(pedido.estado).toBe('AUTORIZADA');
    expect(pedido.chaveAcesso).toBe(CHAVE);
    expect(pedido.bloqueadoAte).toBeNull();
    expect(c.repo.xmlAutorizadoDe(ID)).toBe('xml-autorizado');
    expect(c.registro.ver()).toEqual([
      'montar',
      'validar',
      'assinar',
      'transitar:ENVIANDO',
      'enviar',
      'transitar:AUTORIZADA',
    ]);
  });

  it('PENDENTE rejeitada pela Sefin grava REJEITADA com os motivos', async () => {
    const c = montarCenario();
    c.sefin.respondeEnvio({ tipo: 'REJEITADA', motivos: ['E0001: invalido'] });

    await executar(c);

    expect(pedidoDe(c).estado).toBe('REJEITADA');
    expect(pedidoDe(c).motivos).toEqual(['E0001: invalido']);
  });

  it('rejeicao E0014 (DPS duplicada) vira INCERTA para consultar, nunca REJEITADA', async () => {
    const c = montarCenario();
    c.sefin.respondeEnvio({
      tipo: 'REJEITADA',
      motivos: ['E0014 - DPS ja existe'],
    });

    await executar(c);

    expect(pedidoDe(c).estado).toBe('INCERTA');
  });

  it('motivos de rejeicao sao truncados', async () => {
    const c = montarCenario();
    const motivos = Array.from({ length: 30 }, () => 'x'.repeat(500));
    c.sefin.respondeEnvio({ tipo: 'REJEITADA', motivos });

    await executar(c);

    expect(pedidoDe(c).motivos).toHaveLength(10);
    expect(pedidoDe(c).motivos[0]).toHaveLength(200);
  });

  it('excecao no envio vira INCERTA com proxima tentativa futura e sem reenvio', async () => {
    const c = montarCenario();
    c.sefin.falhaEnvio(new Error('timeout'));

    await executar(c);

    const pedido = pedidoDe(c);
    expect(pedido.estado).toBe('INCERTA');
    expect(pedido.proximaTentativaEm?.getTime()).toBeGreaterThan(
      AGORA.getTime(),
    );
    expect(c.registro.ver().filter((e) => e === 'enviar')).toHaveLength(1);
  });

  it('resposta INCERTA da Sefin vira INCERTA', async () => {
    const c = montarCenario();
    c.sefin.respondeEnvio({ tipo: 'INCERTA' });

    await executar(c);

    expect(pedidoDe(c).estado).toBe('INCERTA');
  });

  it('INCERTA que existe na Sefin vira AUTORIZADA com o XML consultado', async () => {
    const c = montarCenario({ estado: 'INCERTA', proximaTentativaEm: null });
    c.sefin.respondeConsulta({
      existe: true,
      chaveAcesso: CHAVE,
      xml: 'xml-consultado',
    });

    await executar(c);

    const pedido = pedidoDe(c);
    expect(pedido.estado).toBe('AUTORIZADA');
    expect(pedido.chaveAcesso).toBe(CHAVE);
    expect(c.repo.xmlAutorizadoDe(ID)).toBe('xml-consultado');
    expect(c.registro.ver()).not.toContain('enviar');
  });

  it('INCERTA que nao existe na Sefin volta a PENDENTE com proxima tentativa futura', async () => {
    const c = montarCenario({ estado: 'INCERTA', proximaTentativaEm: null });
    c.sefin.respondeConsulta({ existe: false });

    await executar(c);

    const pedido = pedidoDe(c);
    expect(pedido.estado).toBe('PENDENTE');
    expect(pedido.proximaTentativaEm?.getTime()).toBeGreaterThan(
      AGORA.getTime(),
    );
    expect(c.registro.ver()).not.toContain('enviar');
  });

  it('INCERTA com Sefin indisponivel fica INCERTA e reagendada com backoff', async () => {
    const c = montarCenario({ estado: 'INCERTA', proximaTentativaEm: null });
    c.sefin.falhaConsulta(new SefinIndisponivel());

    await executar(c);

    const pedido = pedidoDe(c);
    expect(pedido.estado).toBe('INCERTA');
    expect(pedido.proximaTentativaEm).toEqual(new Date(somaMs(AGORA, 60_000)));
    expect(c.registro.ver()).not.toContain('enviar');
  });

  it('INCERTA com proxima tentativa futura nao faz nada', async () => {
    const c = montarCenario({
      estado: 'INCERTA',
      proximaTentativaEm: new Date(somaMs(AGORA, 1000)),
    });

    await executar(c);

    expect(c.registro.ver()).toEqual([]);
  });

  it('ENVIANDO com bloqueio expirado vira INCERTA e a Sefin nunca recebe envio naquele passo', async () => {
    const c = montarCenario({
      estado: 'ENVIANDO',
      tentativas: 1,
      bloqueadoAte: new Date(somaMs(AGORA, -1000)),
    });

    await executar(c);

    expect(pedidoDe(c).estado).toBe('INCERTA');
    expect(pedidoDe(c).proximaTentativaEm).not.toBeNull();
    expect(c.registro.ver()).toEqual(['transitar:INCERTA']);
  });

  it('ENVIANDO com bloqueio ainda valido nao faz nada', async () => {
    const c = montarCenario({
      estado: 'ENVIANDO',
      bloqueadoAte: new Date(somaMs(AGORA, 1000)),
    });

    await executar(c);

    expect(pedidoDe(c).estado).toBe('ENVIANDO');
    expect(c.registro.ver()).toEqual([]);
  });

  it('PENDENTE com proxima tentativa futura nao monta nem envia', async () => {
    const c = montarCenario({
      proximaTentativaEm: new Date(somaMs(AGORA, 1000)),
    });

    await executar(c);

    expect(c.registro.ver()).toEqual([]);
    expect(pedidoDe(c).estado).toBe('PENDENTE');
  });

  it('falha de assinatura reagenda com backoff e na N-esima tentativa vira REJEITADA', async () => {
    const c = montarCenario();
    c.assinador.falharCom(new AssinaturaFalhou());

    await executar(c);
    expect(pedidoDe(c).estado).toBe('PENDENTE');
    expect(pedidoDe(c).tentativasLocais).toBe(1);
    expect(pedidoDe(c).tentativas).toBe(0);
    expect(pedidoDe(c).proximaTentativaEm).toEqual(
      new Date(somaMs(AGORA, 60_000)),
    );

    c.relogio.avancar(DUAS_HORAS);
    await executar(c);
    expect(pedidoDe(c).tentativasLocais).toBe(2);
    expect(pedidoDe(c).proximaTentativaEm).toEqual(
      new Date(somaMs(AGORA, DUAS_HORAS + 120_000)),
    );

    c.relogio.avancar(DUAS_HORAS);
    await executar(c);
    expect(pedidoDe(c).estado).toBe('REJEITADA');
    expect(pedidoDe(c).motivos).toEqual(['FALHA_LOCAL_REPETIDA']);
    expect(c.registro.ver()).not.toContain('transitar:ENVIANDO');
    expect(c.registro.ver()).not.toContain('enviar');
  });

  it.each([
    [
      'montador',
      (c: Cenario) =>
        c.montador.falharCom(new DpsInvalida(['servico.descricao: invalido'])),
    ],
    [
      'validador XSD',
      (c: Cenario) =>
        c.validador.falharCom(new DpsInvalida(['servico.descricao: invalido'])),
    ],
  ])('DpsInvalida no %s grava REJEITADA sem enviar', async (_nome, falhar) => {
    const c = montarCenario();
    falhar(c);

    await executar(c);

    expect(pedidoDe(c).estado).toBe('REJEITADA');
    expect(pedidoDe(c).motivos).toEqual(['servico.descricao: invalido']);
    expect(c.registro.ver()).not.toContain('enviar');
  });

  it('transicao perdida (outro processo mudou o estado) nao envia', async () => {
    const c = montarCenario();
    c.montador.aoMontarFazer(() => c.repo.mudarEstadoDireto(ID, 'AUTORIZADA'));

    await executar(c);

    expect(pedidoDe(c).estado).toBe('AUTORIZADA');
    expect(c.registro.ver()).not.toContain('enviar');
  });

  it('pedido inexistente lanca PEDIDO_NAO_ENCONTRADO', async () => {
    const c = montarCenario();

    await expect(executar(c, 'pedido-inexistente')).rejects.toBeInstanceOf(
      PedidoNaoEncontrado,
    );
  });

  it('monta a DPS com serie e numero do pedido, ambiente da config e emitidaEm de agora menos 60 s', async () => {
    const c = montarCenario({ serie: '7', numeroDps: 42 });
    c.sefin.respondeEnvio(AUTORIZADA);

    await executar(c);

    expect(c.montador.ultimoDados()).toMatchObject({
      serie: '7',
      numero: 42,
      ambiente: 'PRODUCAO_RESTRITA',
      emitidaEm: '2026-12-20T09:59:00-03:00',
    });
  });
});

describe('entrega da nota autorizada a Conferencia', () => {
  it('autorizada no envio: uma entrega com escritorio, cliente e o XML autorizado', async () => {
    const c = montarCenario();
    c.sefin.respondeEnvio(AUTORIZADA);

    await executar(c);

    expect(c.entrega.entregas).toEqual([
      {
        escritorioId: ESCRITORIO_ID,
        clienteId: c.repo.todos().find((p) => p.id === ID)?.clienteId,
        xmlAutorizado: 'xml-autorizado',
      },
    ]);
  });

  it('autorizada pela consulta da INCERTA: entrega o XML vindo da consulta', async () => {
    const c = montarCenario({ estado: 'INCERTA' });
    c.sefin.respondeConsulta({
      existe: true,
      chaveAcesso: CHAVE,
      xml: 'xml-consultado',
    });

    await executar(c);

    expect(c.entrega.entregas).toHaveLength(1);
    expect(c.entrega.entregas[0]?.xmlAutorizado).toBe('xml-consultado');
  });

  it('rejeitada: nada e entregue', async () => {
    const c = montarCenario();
    c.sefin.respondeEnvio({ tipo: 'REJEITADA', motivos: ['E1'] });

    await executar(c);

    expect(c.entrega.entregas).toHaveLength(0);
  });

  it('entrega falha: pedido segue AUTORIZADA e o passo nao lanca', async () => {
    const c = montarCenario({}, new EntregaConferenciaFalso(undefined, true));
    c.sefin.respondeEnvio(AUTORIZADA);

    await expect(executar(c)).resolves.toBeUndefined();

    expect(pedidoDe(c).estado).toBe('AUTORIZADA');
    expect(c.entrega.entregas).toHaveLength(0);
  });

  it('transicao perdida para outra particao: nao entrega (quem venceu entrega)', async () => {
    const c = montarCenario();
    c.sefin.respondeEnvio(AUTORIZADA);
    c.repo.transitar = () => Promise.resolve(false);

    await executar(c);

    expect(c.entrega.entregas).toHaveLength(0);
  });
});
