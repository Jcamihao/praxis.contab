import { validarEnv } from '../env';

export const CONFIG_AUTH = Symbol('CONFIG_AUTH');

export interface ConfigAuth {
  origem: string;
  cookieSecure: boolean;
  jwtSecret: string;
}

// Le e valida o ambiente (falha alto na subida; nunca ecoa valor).
export function lerConfigAuth(): ConfigAuth {
  const env = validarEnv();
  return {
    origem: env.CORS_ORIGIN,
    cookieSecure: env.COOKIE_SECURE,
    jwtSecret: env.JWT_SECRET,
  };
}

// Acesso expira em 8 h; o cookie csrf vive o mesmo tempo.
export const ACESSO_SEGUNDOS = 8 * 60 * 60;
