import {
  CNPJ_PRESTADOR,
  CLIENTE_ID,
  ESCRITORIO_ID,
  dadosNotaTeste,
  pedidoTeste,
} from '../../../test/apoio/pedido-teste';
import { AssinadorXmlFalso } from '../../../test/apoio/assinador-xml-falso';
import { CalculadorHashFalso } from '../../../test/apoio/calculador-hash-falso';
import { ClienteSefinFalso } from '../../../test/apoio/cliente-sefin-falso';
import { EntregaConferenciaFalso } from '../../../test/apoio/entrega-conferencia-falsa';
import { LeitorClienteFalso } from '../../../test/apoio/leitor-cliente-falso';
import { MontadorDpsFalso } from '../../../test/apoio/montador-dps-falso';
import { MontadorEventoFalso } from '../../../test/apoio/montador-evento-falso';
import { RegistroChamadas } from '../../../test/apoio/registro-chamadas';
import { RelogioFalso } from '../../../test/apoio/relogio-falso';
import { RepositorioCertificadosFalso } from '../../../test/apoio/repositorio-certificados-falso';
import { RepositorioPedidosMemoria } from '../../../test/apoio/repositorio-pedidos-memoria';
import { ValidadorXsdFalso } from '../../../test/apoio/validador-xsd-falso';
import { XML_SEGREDO } from '../../../test/apoio/montador-dps-falso';
import { SolicitarEmissao } from './solicitar-emissao';
import { ProcessarPedido } from './processar-pedido';

const AGORA = new Date('2026-12-20T13:00:00Z');
const CHAVE = '35261211111111000111550010000000011000000011';
const SEGREDOS = [CNPJ_PRESTADOR, CHAVE, XML_SEGREDO];

async function erroDe(promessa: Promise<unknown>): Promise<Error> {
  try {
    await promessa;
  } catch (erro) {
    if (erro instanceof Error) return erro;
    throw erro;
  }
  throw new Error('a operacao deveria ter falhado');
}

function esperarSemSegredos(erro: Error): void {
  for (const segredo of SEGREDOS) {
    expect(erro.message).not.toContain(segredo);
  }
}

describe('erros do modulo de pedidos nao carregam dados sensiveis', () => {
  it('CNPJ do prestador diferente nao ecoa CNPJ', async () => {
    const clientes = new LeitorClienteFalso();
    clientes.cadastrar(ESCRITORIO_ID, CLIENTE_ID, CNPJ_PRESTADOR);
    const caso = new SolicitarEmissao(
      clientes,
      new RepositorioCertificadosFalso(),
      new RepositorioPedidosMemoria(),
      new CalculadorHashFalso(),
      new RelogioFalso(AGORA),
      { serie: '1', ambiente: 'PRODUCAO_RESTRITA' },
    );
    const dadosDeOutro = {
      ...dadosNotaTeste(),
      prestador: { ...dadosNotaTeste().prestador, cnpj: '99999999000199' },
    };

    const erro = await erroDe(
      caso.executar({
        escritorioId: ESCRITORIO_ID,
        clienteId: CLIENTE_ID,
        chaveIdempotencia: 'chave-1',
        dados: dadosDeOutro,
      }),
    );

    esperarSemSegredos(erro);
    expect(erro.message).not.toContain('99999999000199');
  });

  it('falhas de envio e de montagem nao chegam ao chamador com CNPJ, chave ou XML', async () => {
    const registro = new RegistroChamadas();
    const repo = new RepositorioPedidosMemoria(registro);
    const sefin = new ClienteSefinFalso(registro);
    const montador = new MontadorDpsFalso(registro);
    repo.inserir(pedidoTeste());
    sefin.falhaEnvio(
      new Error(`envio recusou ${CNPJ_PRESTADOR} ${CHAVE} ${XML_SEGREDO}`),
    );
    const caso = new ProcessarPedido(
      repo,
      montador,
      new MontadorEventoFalso(new RegistroChamadas()),
      new ValidadorXsdFalso(registro),
      new ValidadorXsdFalso(new RegistroChamadas()),
      new AssinadorXmlFalso(registro),
      sefin,
      new RelogioFalso(AGORA),
      new EntregaConferenciaFalso(),
      {
        ambiente: 'PRODUCAO_RESTRITA',
        bloqueioMs: 60_000,
        maximoTentativasLocais: 3,
      },
    );

    await expect(
      caso.executar({ escritorioId: ESCRITORIO_ID, pedidoId: 'pedido-1' }),
    ).resolves.toBeUndefined();

    expect(repo.todos()[0].estado).toBe('INCERTA');
    expect(JSON.stringify(repo.todos())).not.toContain(XML_SEGREDO);
  });
});
