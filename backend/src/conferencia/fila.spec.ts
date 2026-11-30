import { FilaProcessamento } from './fila';

// Tarefa que só termina quando o teste manda.
function tarefaManual() {
  let liberar: () => void = () => undefined;
  const fim = new Promise<void>((r) => (liberar = r));
  return { liberar, fim };
}

describe('FilaProcessamento', () => {
  it('roda no máximo `limite` tarefas ao mesmo tempo, e exatamente `limite` quando há fila', async () => {
    const fila = new FilaProcessamento(3);
    let emVoo = 0;
    let pico = 0;
    const manuais = Array.from({ length: 7 }, tarefaManual);
    manuais.forEach((m) =>
      fila.enfileirar(async () => {
        emVoo++;
        pico = Math.max(pico, emVoo);
        await m.fim;
        emVoo--;
      }),
    );
    await new Promise((r) => setImmediate(r));
    expect(emVoo).toBe(3);
    manuais.forEach((m) => m.liberar());
    await fila.aguardar();
    expect(pico).toBe(3);
    expect(emVoo).toBe(0);
  });

  it('tarefa que rejeita ou lança de forma síncrona não derruba o processo, não vaza vaga e não descarta as outras', async () => {
    const rejeicoes: unknown[] = [];
    const ouvinte = (r: unknown) => rejeicoes.push(r);
    process.on('unhandledRejection', ouvinte);
    try {
      const fila = new FilaProcessamento(1);
      const rodou: string[] = [];
      fila.enfileirar(() => {
        throw new Error('sincrona');
      });
      fila.enfileirar(() => Promise.reject(new Error('rejeitada')));
      fila.enfileirar(() => {
        rodou.push('c');
        return Promise.resolve();
      });
      fila.enfileirar(() => {
        rodou.push('d');
        return Promise.resolve();
      });
      await fila.aguardar();
      expect(rodou).toEqual(['c', 'd']);
      await new Promise((r) => setImmediate(r));
      expect(rejeicoes).toEqual([]);
      // a vaga voltou: uma tarefa nova ainda roda
      fila.enfileirar(() => {
        rodou.push('e');
        return Promise.resolve();
      });
      await fila.aguardar();
      expect(rodou).toEqual(['c', 'd', 'e']);
    } finally {
      process.off('unhandledRejection', ouvinte);
    }
  });

  it('aguardar resolve na hora quando a fila está vazia', async () => {
    await expect(new FilaProcessamento(3).aguardar()).resolves.toBeUndefined();
  });
});
