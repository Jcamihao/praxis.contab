// Fila simples do processamento em segundo plano: no máximo `limite` tarefas ao mesmo tempo.
// Sem biblioteca nova e sem persistência: se o processo cair, os documentos ficam 'processando'
// (limite conhecido, ver HANDOFF).
export class FilaProcessamento {
  private pendentes: Array<() => Promise<void>> = [];
  private ativos = 0;
  private ociosos: Array<() => void> = [];

  constructor(private readonly limite: number) {}

  enfileirar(tarefa: () => Promise<void>): void {
    this.pendentes.push(tarefa);
    this.bombear();
  }

  // Resolve quando não há tarefa rodando nem esperando. Usado só em teste.
  aguardar(): Promise<void> {
    if (this.ativos === 0 && this.pendentes.length === 0) {
      return Promise.resolve();
    }
    return new Promise((resolver) => this.ociosos.push(resolver));
  }

  private bombear(): void {
    while (this.ativos < this.limite && this.pendentes.length > 0) {
      const tarefa = this.pendentes.shift() as () => Promise<void>;
      this.ativos++;
      // Promise.resolve().then: tarefa que lança de forma síncrona também não trava a fila.
      Promise.resolve()
        .then(tarefa)
        .catch(() => undefined)
        .finally(() => {
          this.ativos--;
          this.bombear();
          if (this.ativos === 0 && this.pendentes.length === 0) {
            this.ociosos.splice(0).forEach((resolver) => resolver());
          }
        });
    }
  }
}
