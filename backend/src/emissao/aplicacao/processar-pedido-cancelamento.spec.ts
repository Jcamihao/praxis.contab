import { DpsInvalida } from '../dominio/dps';
import { AssinaturaFalhou } from '../dominio/erros';
import type { CancelamentoRegistrado } from '../dominio/cancelamento';
import type { Pedido } from '../dominio/pedido';
import { AssinadorXmlFalso } from '../../../test/apoio/assinador-xml-falso';
import { ClienteSefinFalso } from '../../../test/apoio/cliente-sefin-falso';
import {
  MontadorEventoFalso,
  XML_EVENTO_SEGREDO,
} from '../../../test/apoio/montador-evento-falso';
import { EntregaConferenciaFalso } from '../../../test/apoio/entrega-conferencia-falsa';
import {
  CHAVE_ACESSO_TESTE,
  CNPJ_PRESTADOR,
  pedidoTeste,
} from '../../../test/apoio/pedido-teste';
import { RegistroChamadas } from '../../../test/apoio/registro-chamadas';
import { RelogioFalso } from '../../../test/apoio/relogio-falso';
import { RepositorioPedidosMemoria } from '../../../test/apoio/repositorio-pedidos-memoria';
import { ValidadorXsdFalso } from '../../../test/apoio/validador-xsd-falso';
import { ProcessarPedido } from './processar-pedido';

const AGORA = new Date('2026-12-22T13:00:00Z');
const ID = 'pedido-1';
const UM_MINUTO = 60_000;
const CONFIG = {
  ambiente: 'PRODUCAO_RESTRITA' as const,
  bloqueioMs: UM_MINUTO,
  maximoTentativasLocais: 2,
};
const JUSTIFICATIVA = 'Servico nao prestado, pedido retirado pelo tomador';
const REGISTRADO: CancelamentoRegistrado = {
  chaveIdempotencia: 'cancelamento-1',
  hashCorpo: 'hash:cancelamento',
  motivoCodigo: '2',
  justificativa: JUSTIFICATIVA,
};

type Cenario = {
  caso: ProcessarPedido;
  registro: RegistroChamadas;
  repo: RepositorioPedidosMemoria;
  montadorEvento: MontadorEventoFalso;
  validadorEvento: ValidadorXsdFalso;
  assinador: AssinadorXmlFalso;
  sefin: ClienteSefinFalso;
  entrega: EntregaConferenciaFalso;
};

function cenario(sobrescrito: Partial<Pedido> = {}): Cenario {
  const registro = new RegistroChamadas();
  const repo = new RepositorioPedidosMemoria(registro, () => AGORA);
  const montadorEvento = new MontadorEventoFalso(registro);
  const validadorEvento = new ValidadorXsdFalso(registro);
  const assinador = new AssinadorXmlFalso(registro);
  const sefin = new ClienteSefinFalso(registro);
  const entrega = new EntregaConferenciaFalso();
  repo.inserir(
    pedidoTeste({
      id: ID,
      estado: 'CANCELANDO',
      chaveAcesso: CHAVE_ACESSO_TESTE,
      cancelamento: REGISTRADO,
      ...sobrescrito,
    }),
  );
  const caso = new ProcessarPedido(
    repo,
    // Emissao nunca roda neste cenario: qualquer coisa que registre a chamada basta.
    { montar: () => '<infDPS/>' },
    montadorEvento,
    { validar: () => Promise.resolve() },
    validadorEvento,
    assinador,
    sefin,
    new RelogioFalso(AGORA),
    entrega,
    CONFIG,
  );
  return {
    caso,
    registro,
    repo,
    montadorEvento,
    validadorEvento,
    assinador,
    sefin,
    entrega,
  };
}

async function pedidoAtual(c: Cenario): Promise<Pedido> {
  const pedido = await c.repo.obter('escritorio-1', ID);
  if (pedido === null) throw new Error('pedido sumiu');
  return pedido;
}

describe('ProcessarPedido em CANCELANDO', () => {
  it('evento aceito: CANCELADA, guarda o evento retornado e limpa os bloqueios', async () => {
    const c = cenario();
    c.sefin.respondeEvento({ tipo: 'ACEITO', xml: 'xml-evento-sefin' });

    await c.caso.executar({ escritorioId: 'escritorio-1', pedidoId: ID });

    const pedido = await pedidoAtual(c);
    expect(pedido.estado).toBe('CANCELADA');
    expect(pedido.bloqueadoAte).toBeNull();
    expect(pedido.proximaTentativaEm).toBeNull();
    expect(c.repo.xmlEventoDe(ID)).toBe('xml-evento-sefin');
    expect(c.registro.ver()).toEqual([
      'montar-evento',
      'validar',
      'assinar',
      'reagendar',
      'enviar-evento',
      'transitar:CANCELADA',
    ]);
  });

  it('monta o evento com os dados do pedido: chave, CNPJ, motivo, justificativa e hora', async () => {
    const c = cenario();
    c.sefin.respondeEvento({ tipo: 'ACEITO', xml: 'xml-evento-sefin' });

    await c.caso.executar({ escritorioId: 'escritorio-1', pedidoId: ID });

    expect(c.montadorEvento.ultimoDados()).toEqual({
      chaveAcesso: CHAVE_ACESSO_TESTE,
      ambiente: 'PRODUCAO_RESTRITA',
      cnpjPrestador: CNPJ_PRESTADOR,
      motivoCodigo: '2',
      justificativa: JUSTIFICATIVA,
      geradoEm: '2026-12-22T09:59:00-03:00',
    });
  });

  it('evento rejeitado: nota volta para AUTORIZADA com os motivos, sem perder o cancelamento', async () => {
    const c = cenario();
    c.sefin.respondeEvento({
      tipo: 'REJEITADO',
      motivos: ['E0822 fora do prazo'],
    });

    await c.caso.executar({ escritorioId: 'escritorio-1', pedidoId: ID });

    const pedido = await pedidoAtual(c);
    expect(pedido.estado).toBe('AUTORIZADA');
    expect(pedido.motivos).toEqual(['E0822 fora do prazo']);
    expect(pedido.cancelamento).toEqual(REGISTRADO);
    expect(c.repo.xmlEventoDe(ID)).toBeUndefined();
    // A nota ja foi entregue na primeira autorizacao: voltar para AUTORIZADA nao reentrega.
    expect(c.entrega.entregas).toHaveLength(0);
  });

  it('timeout no evento: fica CANCELANDO com adiamento e bloqueio, nunca marca CANCELADA', async () => {
    const c = cenario();
    c.sefin.falhaEvento(new Error('timeout de rede com segredo'));

    await c.caso.executar({ escritorioId: 'escritorio-1', pedidoId: ID });

    const pedido = await pedidoAtual(c);
    expect(pedido.estado).toBe('CANCELANDO');
    expect(pedido.tentativas).toBe(1);
    expect(pedido.proximaTentativaEm).not.toBeNull();
    expect(pedido.motivos).toEqual([]);
  });

  it('depois de uma tentativa incerta: consulta antes de reenviar', async () => {
    const c = cenario({ tentativas: 1 });
    c.sefin.respondeConsultaEvento(false);
    c.sefin.respondeEvento({ tipo: 'ACEITO', xml: 'xml-evento-sefin' });

    await c.caso.executar({ escritorioId: 'escritorio-1', pedidoId: ID });

    expect(c.registro.ver()).toEqual([
      'consultar-evento',
      'montar-evento',
      'validar',
      'assinar',
      'reagendar',
      'enviar-evento',
      'transitar:CANCELADA',
    ]);
  });

  it('consulta confirma o cancelamento: conclui sem enviar o evento outra vez', async () => {
    const c = cenario({ tentativas: 1 });
    c.sefin.respondeConsultaEvento(true);

    await c.caso.executar({ escritorioId: 'escritorio-1', pedidoId: ID });

    expect(c.registro.ver()).toEqual([
      'consultar-evento',
      'transitar:CANCELADA',
    ]);
    expect(await pedidoAtual(c)).toMatchObject({ estado: 'CANCELADA' });
  });

  it('falha na consulta nao envia nada: adiada para nova rodada', async () => {
    const c = cenario({ tentativas: 1 });
    c.sefin.falhaConsultaEvento(new Error('Sefin indisponivel'));

    await c.caso.executar({ escritorioId: 'escritorio-1', pedidoId: ID });

    expect(c.registro.ver()).toEqual(['consultar-evento', 'reagendar']);
    expect(await pedidoAtual(c)).toMatchObject({ estado: 'CANCELANDO' });
  });

  it('primeira tentativa nao consulta: envia direto', async () => {
    const c = cenario();
    c.sefin.respondeEvento({ tipo: 'ACEITO', xml: 'xml-evento-sefin' });

    await c.caso.executar({ escritorioId: 'escritorio-1', pedidoId: ID });

    expect(c.registro.ver()).not.toContain('consultar-evento');
  });

  it('falha local temporaria: adiamento com backoff, nota segue CANCELANDO', async () => {
    const c = cenario();
    c.assinador.falharCom(new AssinaturaFalhou());

    await c.caso.executar({ escritorioId: 'escritorio-1', pedidoId: ID });

    const pedido = await pedidoAtual(c);
    expect(pedido.estado).toBe('CANCELANDO');
    expect(pedido.tentativasLocais).toBe(1);
    expect(pedido.proximaTentativaEm).not.toBeNull();
    expect(c.registro.ver()).not.toContain('enviar-evento');
  });

  it('falha local repetida: nota volta para AUTORIZADA so com o codigo do erro', async () => {
    const c = cenario({ tentativasLocais: 1 });
    c.assinador.falharCom(new AssinaturaFalhou());

    await c.caso.executar({ escritorioId: 'escritorio-1', pedidoId: ID });

    const pedido = await pedidoAtual(c);
    expect(pedido.estado).toBe('AUTORIZADA');
    expect(pedido.motivos).toEqual(['FALHA_LOCAL_REPETIDA']);
  });

  it('evento invalido no schema: AUTORIZADA com os motivos, sem enviar', async () => {
    const c = cenario();
    c.validadorEvento.falharCom(new DpsInvalida(['dhEvento: invalido']));

    await c.caso.executar({ escritorioId: 'escritorio-1', pedidoId: ID });

    const pedido = await pedidoAtual(c);
    expect(pedido.estado).toBe('AUTORIZADA');
    expect(pedido.motivos).toEqual(['dhEvento: invalido']);
    expect(c.registro.ver()).not.toContain('enviar-evento');
  });

  it('cancelamento sem dados (banco corrompido): nao envia nada', async () => {
    const c = cenario({ cancelamento: null });

    await c.caso.executar({ escritorioId: 'escritorio-1', pedidoId: ID });

    expect(c.registro.ver()).toEqual([]);
    expect(await pedidoAtual(c)).toMatchObject({ estado: 'CANCELANDO' });
  });

  it('o XML segredo do montador nunca vai para os motivos do pedido', async () => {
    const c = cenario();
    c.montadorEvento.falharCom(new Error(`falha ${XML_EVENTO_SEGREDO}`));
    c.repo.inserir(
      await pedidoAtual(c).then((p) => ({ ...p, tentativasLocais: 1 })),
    );

    await c.caso.executar({ escritorioId: 'escritorio-1', pedidoId: ID });

    const pedido = await pedidoAtual(c);
    expect(JSON.stringify(pedido.motivos)).not.toContain('XML-SEGREDO');
  });
});
