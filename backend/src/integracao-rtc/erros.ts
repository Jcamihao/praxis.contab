import type { Calculadora } from './tipos';

// Calculadora fora do ar (rede, timeout, 502/503/504 esgotados): falha temporária, nunca divergência.
export class RtcIndisponivelError extends Error {
  constructor(readonly calculadora: Calculadora) {
    super(`Calculadora ${calculadora} indisponível`);
    this.name = 'RtcIndisponivelError';
  }
}

// Calculadora recusou a requisição (4xx): é bug do nosso lado (payload inválido), não indisponibilidade.
// Só códigos de erro entram na mensagem; corpo, XML e CNPJ nunca.
export class RtcContratoError extends Error {
  constructor(
    readonly calculadora: Calculadora,
    readonly status: number,
    readonly codigos: string[],
  ) {
    const lista = codigos.length > 0 ? `, codigos: ${codigos.join(', ')}` : '';
    super(
      `Calculadora ${calculadora} recusou a requisição (HTTP ${status}${lista})`,
    );
    this.name = 'RtcContratoError';
  }
}

// Operação que o chamador montou errado (campo ausente ou fora do formato). Bug do nosso lado:
// nada é enviado à calculadora. A mensagem traz só o nome do campo, nunca o valor.
export class RtcEntradaInvalidaError extends Error {
  constructor(readonly campo: string) {
    super(`Operação inválida para a calculadora: campo ${campo}`);
    this.name = 'RtcEntradaInvalidaError';
  }
}
