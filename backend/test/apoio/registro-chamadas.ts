// Registra a ordem das chamadas aos fakes: os specs provam o que acontece antes e depois do ENVIANDO.
export class RegistroChamadas {
  private readonly eventos: string[] = [];

  registrar(evento: string): void {
    this.eventos.push(evento);
  }

  ver(): string[] {
    return [...this.eventos];
  }
}
