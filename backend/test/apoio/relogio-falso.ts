import type { Relogio } from '../../src/emissao/dominio/portas/relogio';

export class RelogioFalso implements Relogio {
  private atual: Date;

  constructor(inicio: Date) {
    this.atual = new Date(inicio.getTime());
  }

  agora(): Date {
    return new Date(this.atual.getTime());
  }

  avancar(ms: number): void {
    this.atual = new Date(this.atual.getTime() + ms);
  }
}
