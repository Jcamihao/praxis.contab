import { readFileSync } from 'fs';
import { join } from 'path';
import { FalhaSefinIndisponivel } from './classificador-erros';
import { DisjuntorSefin } from './disjuntor-sefin';

class Relogio {
  agoraMs = 1_000_000;
  agora = (): number => this.agoraMs;
  avancar(ms: number): void {
    this.agoraMs += ms;
  }
}

const falha = (): Promise<never> =>
  Promise.reject(new FalhaSefinIndisponivel());
const ok = (): Promise<string> => Promise.resolve('ok');

describe('DisjuntorSefin', () => {
  let relogio: Relogio;
  let disjuntor: DisjuntorSefin;

  beforeEach(() => {
    relogio = new Relogio();
    disjuntor = new DisjuntorSefin(relogio.agora);
  });

  it('fechado executa a acao e devolve o resultado', async () => {
    await expect(disjuntor.executar(ok)).resolves.toBe('ok');
  });

  it('abre apos 3 falhas e nao chama a acao enquanto aberto', async () => {
    for (let i = 0; i < 3; i++) {
      await expect(disjuntor.executar(falha)).rejects.toThrow(
        FalhaSefinIndisponivel,
      );
    }
    const acao = jest.fn(ok);
    await expect(disjuntor.executar(acao)).rejects.toThrow(
      FalhaSefinIndisponivel,
    );
    expect(acao).not.toHaveBeenCalled();
  });

  it('sucesso no meio zera a contagem de falhas', async () => {
    await expect(disjuntor.executar(falha)).rejects.toThrow();
    await expect(disjuntor.executar(falha)).rejects.toThrow();
    await disjuntor.executar(ok);
    await expect(disjuntor.executar(falha)).rejects.toThrow();
    await expect(disjuntor.executar(falha)).rejects.toThrow();
    await expect(disjuntor.executar(ok)).resolves.toBe('ok');
  });

  it('erro que nao e falha de Sefin nao conta', async () => {
    const recusa = () => Promise.reject(new Error('recusa'));
    for (let i = 0; i < 5; i++) {
      await expect(disjuntor.executar(recusa)).rejects.toThrow('recusa');
    }
    await expect(disjuntor.executar(ok)).resolves.toBe('ok');
  });

  it('apos 30 s deixa uma sonda passar; sonda com sucesso fecha', async () => {
    await abrirDisjuntor(disjuntor);
    relogio.avancar(30_000);
    await expect(disjuntor.executar(ok)).resolves.toBe('ok');
    await expect(disjuntor.executar(ok)).resolves.toBe('ok');
  });

  it('sonda que falha reabre por mais 30 s', async () => {
    await abrirDisjuntor(disjuntor);
    relogio.avancar(30_000);
    await expect(disjuntor.executar(falha)).rejects.toThrow();
    relogio.avancar(29_999);
    const acao = jest.fn(ok);
    await expect(disjuntor.executar(acao)).rejects.toThrow(
      FalhaSefinIndisponivel,
    );
    expect(acao).not.toHaveBeenCalled();
  });

  it('com sonda em andamento, outra chamada nao passa', async () => {
    await abrirDisjuntor(disjuntor);
    relogio.avancar(30_000);
    let liberar: () => void = () => undefined;
    const sonda = disjuntor.executar(
      () => new Promise<string>((resolver) => (liberar = () => resolver('ok'))),
    );
    const acao = jest.fn(ok);
    await expect(disjuntor.executar(acao)).rejects.toThrow(
      FalhaSefinIndisponivel,
    );
    expect(acao).not.toHaveBeenCalled();
    liberar();
    await expect(sonda).resolves.toBe('ok');
  });

  it('nao importa nada de integracao-rtc', () => {
    const fonte = readFileSync(join(__dirname, 'disjuntor-sefin.ts'), 'utf8');
    expect(fonte).not.toMatch(/integracao-rtc/);
  });
});

async function abrirDisjuntor(disjuntor: DisjuntorSefin): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await expect(disjuntor.executar(falha)).rejects.toThrow();
  }
}
