// Validação das variáveis de ambiente na subida. Nunca imprime valores:
// só os nomes das variáveis com problema (segredos não podem ir para log).

export interface Env {
  DATABASE_URL: string;
  DATABASE_URL_OWNER: string;
  PORT: number;
  RTC_REGIME_REGULAR_URL: string;
  RTC_SIMPLES_NACIONAL_URL: string;
  JWT_SECRET: string;
}

const TAMANHO_MINIMO_JWT_SECRET = 32;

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
  };
}
