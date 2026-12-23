import type {
  EntregaConferencia,
  EntregaNotaAutorizada,
} from '../../src/emissao/dominio/portas/entrega-conferencia';
import type { RegistroChamadas } from './registro-chamadas';

// Registra entregas iguais as do worker. `falhar` faz a chamada lancar sem registrar.
export class EntregaConferenciaFalso implements EntregaConferencia {
  readonly entregas: EntregaNotaAutorizada[] = [];

  constructor(
    private readonly registro?: RegistroChamadas,
    private readonly falhar = false,
  ) {}

  entregar(nota: EntregaNotaAutorizada): Promise<void> {
    this.registro?.registrar('entrega');
    if (this.falhar)
      return Promise.reject(new Error('conferencia indisponivel'));
    this.entregas.push(nota);
    return Promise.resolve();
  }
}
