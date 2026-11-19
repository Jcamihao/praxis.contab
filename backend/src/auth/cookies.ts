import type { CookieOptions } from 'express';
import { ACESSO_SEGUNDOS } from './auth.config';

export const COOKIE_ACESSO = 'praxis_acesso';
export const COOKIE_CSRF = 'praxis_csrf';

// httpOnly: o JS do front nunca le o JWT.
export const opcoesAcesso = (secure: boolean): CookieOptions => ({
  httpOnly: true,
  secure,
  sameSite: 'lax',
  path: '/',
  maxAge: ACESSO_SEGUNDOS * 1000,
});

// Legivel pelo JS: o front copia o valor para o header X-CSRF-Token.
export const opcoesCsrf = (secure: boolean): CookieOptions => ({
  httpOnly: false,
  secure,
  sameSite: 'lax',
  path: '/',
  maxAge: ACESSO_SEGUNDOS * 1000,
});
