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

export class ChaveIdempotenciaInvalida extends ErroDominio {
  readonly codigo = 'CHAVE_IDEMPOTENCIA_INVALIDA';

  constructor() {
    super(
      'Chave de idempotencia invalida: use de 1 a 128 letras, numeros, _ ou -',
    );
  }
}

export class IdempotencyKeyReutilizada extends ErroDominio {
  readonly codigo = 'IDEMPOTENCY_KEY_REUTILIZADA';

  constructor() {
    super('Chave de idempotencia ja usada com outro conteudo');
  }
}

export class PedidoNaoEncontrado extends ErroDominio {
  readonly codigo = 'PEDIDO_NAO_ENCONTRADO';

  constructor() {
    super('Pedido nao encontrado');
  }
}

export class ClienteNaoEncontrado extends ErroDominio {
  readonly codigo = 'CLIENTE_NAO_ENCONTRADO';

  constructor() {
    super('Cliente nao encontrado');
  }
}

export class PrestadorDiferenteDoCliente extends ErroDominio {
  readonly codigo = 'PRESTADOR_DIFERENTE_DO_CLIENTE';

  constructor() {
    super('O prestador da DPS nao e o cliente autenticado');
  }
}

export class TransicaoInvalida extends ErroDominio {
  readonly codigo = 'TRANSICAO_INVALIDA';

  constructor() {
    super('Transicao de estado do pedido invalida');
  }
}

export class NumeroDpsInvalido extends ErroDominio {
  readonly codigo = 'NUMERO_DPS_INVALIDO';

  constructor() {
    super('Numero da DPS fora da faixa do layout');
  }
}

export class SerieInvalida extends ErroDominio {
  readonly codigo = 'SERIE_INVALIDA';

  constructor() {
    super('Serie da DPS fora do layout');
  }
}

export class DadosPedidoCorrompidos extends ErroDominio {
  readonly codigo = 'DADOS_PEDIDO_CORROMPIDOS';

  constructor() {
    super('Dados do pedido armazenados em forma inesperada');
  }
}

export class RegimeNaoSuportado extends ErroDominio {
  readonly codigo = 'REGIME_NAO_SUPORTADO';

  constructor() {
    super('Regime tributario do cliente nao suportado: so Simples Nacional');
  }
}

export class CursorInvalido extends ErroDominio {
  readonly codigo = 'CURSOR_INVALIDO';

  constructor() {
    super('Cursor de paginacao invalido');
  }
}

export class CertificadoNaoCadastrado extends ErroDominio {
  readonly codigo = 'CERTIFICADO_NAO_CADASTRADO';

  constructor() {
    super('Certificado não cadastrado para este cliente');
  }
}

export class PedidoNaoAutorizado extends ErroDominio {
  readonly codigo = 'PEDIDO_NAO_AUTORIZADO';

  constructor() {
    super('Documento indisponível: o pedido ainda não foi autorizado');
  }
}

export class GeracaoPdfFalhou extends ErroDominio {
  readonly codigo = 'GERACAO_PDF_FALHOU';

  constructor() {
    super('Gerador de DANFSe falhou');
  }
}

export class GeradorPdfNaoConfigurado extends ErroDominio {
  readonly codigo = 'GERADOR_PDF_NAO_CONFIGURADO';

  constructor() {
    super(
      'Variavel EMISSAO_DANFSE_URL ausente: gerador de PDF indisponivel neste ambiente',
    );
  }
}

export class PedidoNaoCancelavel extends ErroDominio {
  readonly codigo = 'PEDIDO_NAO_CANCELAVEL';

  constructor(motivo: string) {
    super(`Cancelamento indisponível: ${motivo}`);
  }
}
