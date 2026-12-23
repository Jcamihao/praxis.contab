// Validação das variáveis de ambiente na subida. Nunca imprime valores:
// só os nomes das variáveis com problema (segredos não podem ir para log).

export interface Env {
  DATABASE_URL: string;
  DATABASE_URL_OWNER: string;
  PORT: number;
  RTC_REGIME_REGULAR_URL: string;
  RTC_SIMPLES_NACIONAL_URL: string;
  JWT_SECRET: string;
  CORS_ORIGIN: string;
  COOKIE_SECURE: boolean;
  // Opcional: so o uso de certificado (modulo emissao) exige. Base64 de 32 bytes.
  EMISSAO_CHAVE_MESTRA?: string;
  // Opcional: so o envio à Sefin (modulo emissao) exige. Deve ser https.
  EMISSAO_SEFIN_URL?: string;
  // Opcional: caminho de um arquivo PEM com as ACs que assinam o certificado da Sefin (cadeia ICP-Brasil).
  EMISSAO_SEFIN_CA?: string;
  // Opcional: ambiente da DPS. Padrao PRODUCAO_RESTRITA (homologacao da Sefin).
  EMISSAO_AMBIENTE?: 'PRODUCAO' | 'PRODUCAO_RESTRITA';
  // Opcional: URL do gerador oficial de DANFSe (servico Go interno). http ou https, sem credenciais.
  EMISSAO_DANFSE_URL?: string;
  // Opcional: intervalo do worker de emissao em ms. Ausente = worker desligado.
  EMISSAO_WORKER_INTERVALO_MS?: number;
  // Opcional: prazo (dias) para aceitar pedido de cancelamento. Ausente = a Sefin decide (E0822).
  // O valor por municipio vem do convenio da Sefin, ainda nao verificado; nunca fixar constante.
  EMISSAO_PRAZO_CANCELAMENTO_DIAS?: number;
}

const TAMANHO_MINIMO_JWT_SECRET = 32;
// Acima de 2^31-1 o setTimeout dispara na hora (laco em espiral); 1 h ja e folga de sobra.
const INTERVALO_WORKER_MAXIMO_MS = 3_600_000;
const TAMANHO_CHAVE_MESTRA = 32;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function ehUrlPostgres(valor: string): boolean {
  return /^postgres(ql)?:\/\//.test(valor);
}

function ehUrlHttp(valor: string): boolean {
  try {
    const url = new URL(valor);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function ehChaveMestra(valor: string): boolean {
  const bytes = Buffer.from(valor, 'base64');
  return (
    BASE64.test(valor) &&
    bytes.toString('base64') === valor &&
    bytes.length === TAMANHO_CHAVE_MESTRA
  );
}

function ehUrlHttps(valor: string): boolean {
  try {
    const url = new URL(valor);
    return (
      url.protocol === 'https:' && url.username === '' && url.password === ''
    );
  } catch {
    return false;
  }
}

function ehUrlHttpSemCredenciais(valor: string): boolean {
  try {
    const url = new URL(valor);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.username === '' &&
      url.password === ''
    );
  } catch {
    return false;
  }
}

function ehInteiroPositivo(valor: string): boolean {
  return /^\d+$/.test(valor) && Number(valor) > 0;
}

function ehPortaValida(valor: string): boolean {
  return /^\d+$/.test(valor) && Number(valor) >= 1 && Number(valor) <= 65535;
}

export function validarEnv(origem: NodeJS.ProcessEnv = process.env): Env {
  const problemas: string[] = [];

  const lerTexto = (
    nome: string,
    valida: (v: string) => boolean,
    motivo: string,
  ): string => {
    const valor = origem[nome];
    if (valor === undefined || valor === '') {
      problemas.push(`${nome} (ausente)`);
      return '';
    }
    if (!valida(valor)) {
      problemas.push(`${nome} (${motivo})`);
    }
    return valor;
  };

  const DATABASE_URL = lerTexto(
    'DATABASE_URL',
    ehUrlPostgres,
    'precisa ser postgres://',
  );
  const DATABASE_URL_OWNER = lerTexto(
    'DATABASE_URL_OWNER',
    ehUrlPostgres,
    'precisa ser postgres://',
  );
  const portaBruta = lerTexto(
    'PORT',
    ehPortaValida,
    'precisa ser porta entre 1 e 65535',
  );
  const RTC_REGIME_REGULAR_URL = lerTexto(
    'RTC_REGIME_REGULAR_URL',
    ehUrlHttp,
    'precisa ser http ou https',
  );
  const RTC_SIMPLES_NACIONAL_URL = lerTexto(
    'RTC_SIMPLES_NACIONAL_URL',
    ehUrlHttp,
    'precisa ser http ou https',
  );
  const JWT_SECRET = lerTexto(
    'JWT_SECRET',
    (v) => v.length >= TAMANHO_MINIMO_JWT_SECRET,
    `precisa ter pelo menos ${TAMANHO_MINIMO_JWT_SECRET} caracteres`,
  );

  const chaveMestraBruta = origem.EMISSAO_CHAVE_MESTRA;
  let EMISSAO_CHAVE_MESTRA: string | undefined;
  if (chaveMestraBruta !== undefined && chaveMestraBruta !== '') {
    if (ehChaveMestra(chaveMestraBruta)) {
      EMISSAO_CHAVE_MESTRA = chaveMestraBruta;
    } else {
      problemas.push('EMISSAO_CHAVE_MESTRA (precisa ser base64 de 32 bytes)');
    }
  }

  const sefinBruta = origem.EMISSAO_SEFIN_URL;
  let EMISSAO_SEFIN_URL: string | undefined;
  if (sefinBruta !== undefined && sefinBruta !== '') {
    if (ehUrlHttps(sefinBruta)) {
      EMISSAO_SEFIN_URL = sefinBruta;
    } else {
      problemas.push('EMISSAO_SEFIN_URL (precisa ser https, sem credenciais)');
    }
  }

  const danfseBruta = origem.EMISSAO_DANFSE_URL;
  let EMISSAO_DANFSE_URL: string | undefined;
  if (danfseBruta !== undefined && danfseBruta !== '') {
    if (ehUrlHttpSemCredenciais(danfseBruta)) {
      EMISSAO_DANFSE_URL = danfseBruta;
    } else {
      problemas.push(
        'EMISSAO_DANFSE_URL (precisa ser http ou https, sem credenciais)',
      );
    }
  }

  const sefinCaBruta = origem.EMISSAO_SEFIN_CA;
  const EMISSAO_SEFIN_CA =
    sefinCaBruta !== undefined && sefinCaBruta.trim() !== ''
      ? sefinCaBruta.trim()
      : undefined;

  const ambienteBruto = origem.EMISSAO_AMBIENTE;
  let EMISSAO_AMBIENTE: Env['EMISSAO_AMBIENTE'];
  if (ambienteBruto === 'PRODUCAO' || ambienteBruto === 'PRODUCAO_RESTRITA') {
    EMISSAO_AMBIENTE = ambienteBruto;
  } else if (ambienteBruto !== undefined && ambienteBruto !== '') {
    problemas.push(
      'EMISSAO_AMBIENTE (precisa ser PRODUCAO ou PRODUCAO_RESTRITA)',
    );
  }

  const intervaloBruto = origem.EMISSAO_WORKER_INTERVALO_MS;
  let EMISSAO_WORKER_INTERVALO_MS: number | undefined;
  if (intervaloBruto !== undefined && intervaloBruto !== '') {
    if (
      ehInteiroPositivo(intervaloBruto) &&
      Number(intervaloBruto) <= INTERVALO_WORKER_MAXIMO_MS
    ) {
      EMISSAO_WORKER_INTERVALO_MS = Number(intervaloBruto);
    } else {
      problemas.push(
        'EMISSAO_WORKER_INTERVALO_MS (precisa ser inteiro entre 1 e 3600000)',
      );
    }
  }

  const prazoBruto = origem.EMISSAO_PRAZO_CANCELAMENTO_DIAS;
  let EMISSAO_PRAZO_CANCELAMENTO_DIAS: number | undefined;
  if (prazoBruto !== undefined && prazoBruto !== '') {
    if (ehInteiroPositivo(prazoBruto) && Number(prazoBruto) <= 36_500) {
      EMISSAO_PRAZO_CANCELAMENTO_DIAS = Number(prazoBruto);
    } else {
      problemas.push(
        'EMISSAO_PRAZO_CANCELAMENTO_DIAS (precisa ser inteiro entre 1 e 36500)',
      );
    }
  }

  // Origem do front aceita no CSRF. Padrao de dev; em producao deve vir preenchida.
  const corsBruto = origem.CORS_ORIGIN;
  let CORS_ORIGIN = 'http://localhost:4200';
  if (corsBruto !== undefined && corsBruto !== '') {
    if (ehUrlHttp(corsBruto)) {
      CORS_ORIGIN = new URL(corsBruto).origin;
    } else {
      problemas.push('CORS_ORIGIN (precisa ser http ou https)');
    }
  }

  const cookieBruto = origem.COOKIE_SECURE;
  let COOKIE_SECURE = false;
  if (cookieBruto === 'true' || cookieBruto === 'false') {
    COOKIE_SECURE = cookieBruto === 'true';
  } else if (cookieBruto !== undefined && cookieBruto !== '') {
    problemas.push('COOKIE_SECURE (precisa ser true ou false)');
  }

  if (problemas.length > 0) {
    throw new Error(`Variáveis de ambiente inválidas: ${problemas.join(', ')}`);
  }

  return {
    DATABASE_URL,
    DATABASE_URL_OWNER,
    PORT: Number(portaBruta),
    RTC_REGIME_REGULAR_URL,
    RTC_SIMPLES_NACIONAL_URL,
    JWT_SECRET,
    CORS_ORIGIN,
    COOKIE_SECURE,
    EMISSAO_CHAVE_MESTRA,
    EMISSAO_SEFIN_URL,
    EMISSAO_SEFIN_CA,
    EMISSAO_AMBIENTE,
    EMISSAO_DANFSE_URL,
    EMISSAO_WORKER_INTERVALO_MS,
    EMISSAO_PRAZO_CANCELAMENTO_DIAS,
  };
}
