// Erros de regra do modulo emissao. Mensagens nunca carregam chave, texto ou valor de segredo.
export abstract class ErroDominio extends Error {
  abstract readonly codigo: string;

  constructor(mensagem: string) {
    super(mensagem);
    this.name = new.target.name;
  }
}

export class ChaveMestraAusente extends ErroDominio {
  readonly codigo = 'CHAVE_MESTRA_AUSENTE';

  constructor() {
    super(
      'Variavel EMISSAO_CHAVE_MESTRA ausente: nao e possivel cifrar certificados',
    );
  }
}

export class ChaveMestraInvalida extends ErroDominio {
  readonly codigo = 'CHAVE_MESTRA_INVALIDA';

  constructor() {
    super(
      'Variavel EMISSAO_CHAVE_MESTRA precisa ser base64 de exatamente 32 bytes',
    );
  }
}

export class EnvelopeInvalido extends ErroDominio {
  readonly codigo = 'ENVELOPE_INVALIDO';

  constructor() {
    super('Envelope cifrado invalido ou adulterado');
  }
}
