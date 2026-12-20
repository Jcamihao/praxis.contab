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

export class CertificadoInvalido extends ErroDominio {
  readonly codigo = 'CERTIFICADO_INVALIDO';

  constructor() {
    super('Certificado inválido: arquivo corrompido ou senha incorreta');
  }
}

export class CertificadoVencido extends ErroDominio {
  readonly codigo = 'CERTIFICADO_VENCIDO';

  constructor() {
    super('Certificado vencido');
  }
}

export class CnpjDoCertificadoDiferente extends ErroDominio {
  readonly codigo = 'CNPJ_DIFERENTE';

  constructor() {
    super('O CNPJ do certificado não é o do cliente');
  }
}

export class SefinIndisponivel extends ErroDominio {
  readonly codigo = 'SEFIN_INDISPONIVEL';

  constructor() {
    super('Sefin indisponivel no momento: tente de novo depois');
  }
}

export class CaSefinInvalida extends ErroDominio {
  readonly codigo = 'CA_SEFIN_INVALIDA';

  constructor() {
    super(
      'Variavel EMISSAO_SEFIN_CA aponta para arquivo ilegivel ou sem certificado PEM',
    );
  }
}

export class SefinNaoConfigurada extends ErroDominio {
  readonly codigo = 'SEFIN_NAO_CONFIGURADA';

  constructor() {
    super(
      'Variavel EMISSAO_SEFIN_URL ausente: nao e possivel falar com a Sefin',
    );
  }
}

export class AssinaturaFalhou extends ErroDominio {
  readonly codigo = 'ASSINATURA_FALHOU';

  constructor() {
    super('Falha ao assinar a DPS');
  }
}

export class CertificadoNaoCadastrado extends ErroDominio {
  readonly codigo = 'CERTIFICADO_NAO_CADASTRADO';

  constructor() {
    super('Certificado não cadastrado para este cliente');
  }
}
