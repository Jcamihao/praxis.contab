import { Logger } from '@nestjs/common';
import { AssinaturaFalhou } from '../../dominio/erros';
import type { ReivindicacaoPedido } from '../../dominio/portas/repositorio-pedidos';
import { LacoEmissao, type ConfigLacoEmissao } from './laco-emissao';

jest.useFakeTimers();

const INTERVALO = 1000;
const REIVINDICADO: ReivindicacaoPedido = {
  escritorioId: 'esc-1',
  pedidoId: 'ped-1',
};

// Reivindicador falso: a fila diz o que cada chamada devolve (pedido, nada ou erro).
class ReivindicadorFalso {
  chamadas = 0;
  private respostas: (() => Promise<ReivindicacaoPedido | null>)[] = [];

  proximo(resposta: () => Promise<ReivindicacaoPedido | null>): void {
    this.respostas.push(resposta);
  }

  reivindicarProximo(): Promise<ReivindicacaoPedido | null> {
    this.chamadas++;
    const resposta = this.respostas.shift();
    return resposta ? resposta() : Promise.resolve(null);
  }
}

class ProcessarFalso {
  executados: ReivindicacaoPedido[] = [];
  bloqueio: Promise<void> | null = null;

  async executar(entrada: ReivindicacaoPedido): Promise<void> {
    if (this.bloqueio !== null) await this.bloqueio;
    this.executados.push(entrada);
  }
}

const relogio = { agora: () => new Date('2026-12-21T12:00:00.000Z') };

function laco(
  config: Partial<ConfigLacoEmissao>,
  reivindicador: ReivindicadorFalso,
  processar: ProcessarFalso,
): LacoEmissao {
  return new LacoEmissao(reivindicador, processar, relogio, {
    ligado: true,
    intervaloMs: INTERVALO,
    ...config,
  });
}

function adiantar(ms: number): Promise<void> {
  return jest.advanceTimersByTimeAsync(ms);
}

describe('LacoEmissao', () => {
  let avisos: jest.SpyInstance;

  beforeEach(() => {
    avisos = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    avisos.mockRestore();
  });

  it('desligado por padrao: iniciar nao chama o reivindicador', async () => {
    const reivindicador = new ReivindicadorFalso();
    const processar = new ProcessarFalso();
    const sem = laco({ ligado: false }, reivindicador, processar);
    sem.iniciar();
    await adiantar(10 * INTERVALO);
    await sem.parar();
    expect(reivindicador.chamadas).toBe(0);
  });

  it('erro de um passo nao derruba o laco e so o codigo e registrado', async () => {
    const reivindicador = new ReivindicadorFalso();
    reivindicador.proximo(() => Promise.reject(new AssinaturaFalhou()));
    const processar = new ProcessarFalso();
    const l = laco({}, reivindicador, processar);

    l.iniciar();
    await adiantar(0);
    expect(reivindicador.chamadas).toBe(1);
    await adiantar(INTERVALO);
    expect(reivindicador.chamadas).toBe(2);
    await l.parar();

    expect(avisos).toHaveBeenCalledWith(
      'falha no passo do worker: ASSINATURA_FALHOU',
    );
  });

  it('erro sem codigo de dominio registra so ERRO_INESPERADO', async () => {
    const reivindicador = new ReivindicadorFalso();
    reivindicador.proximo(() => Promise.reject(new Error('segredo do banco')));
    const l = laco({}, reivindicador, new ProcessarFalso());

    l.iniciar();
    await adiantar(0);
    await l.parar();

    expect(avisos).toHaveBeenCalledWith(
      'falha no passo do worker: ERRO_INESPERADO',
    );
    expect(avisos.mock.calls.flat().join(' ')).not.toContain(
      'segredo do banco',
    );
  });

  it('respeita o intervalo quando nao ha pedido', async () => {
    const reivindicador = new ReivindicadorFalso();
    const l = laco({}, reivindicador, new ProcessarFalso());

    l.iniciar();
    await adiantar(0);
    expect(reivindicador.chamadas).toBe(1);
    await adiantar(INTERVALO - 1);
    expect(reivindicador.chamadas).toBe(1);
    await adiantar(1);
    expect(reivindicador.chamadas).toBe(2);
    await l.parar();
  });

  it('com pedido processado repete sem esperar o intervalo', async () => {
    const reivindicador = new ReivindicadorFalso();
    reivindicador.proximo(() => Promise.resolve(REIVINDICADO));
    const processar = new ProcessarFalso();
    const l = laco({}, reivindicador, processar);

    l.iniciar();
    await adiantar(0);
    expect(processar.executados).toEqual([REIVINDICADO]);
    await adiantar(1);
    expect(reivindicador.chamadas).toBe(2);
    await l.parar();
  });

  it('parar aguarda o passo em andamento e nao agenda mais nada', async () => {
    const reivindicador = new ReivindicadorFalso();
    reivindicador.proximo(() => Promise.resolve(REIVINDICADO));
    const processar = new ProcessarFalso();
    let liberar: () => void = () => undefined;
    processar.bloqueio = new Promise<void>((resolve) => {
      liberar = resolve;
    });
    const l = laco({}, reivindicador, processar);

    l.iniciar();
    await adiantar(0);
    const parada = l.parar();
    let terminou = false;
    void parada.then(() => {
      terminou = true;
    });
    await adiantar(0);
    expect(terminou).toBe(false);

    liberar();
    await parada;
    expect(processar.executados).toEqual([REIVINDICADO]);
    await adiantar(10 * INTERVALO);
    expect(reivindicador.chamadas).toBe(1);
  });

  it('rodarUmPasso devolve false sem pedido e true quando processa', async () => {
    const reivindicador = new ReivindicadorFalso();
    reivindicador.proximo(() => Promise.resolve(REIVINDICADO));
    const processar = new ProcessarFalso();
    const l = laco({ ligado: false }, reivindicador, processar);

    expect(await l.rodarUmPasso()).toBe(true);
    expect(await l.rodarUmPasso()).toBe(false);
    expect(processar.executados).toEqual([REIVINDICADO]);
  });
});
