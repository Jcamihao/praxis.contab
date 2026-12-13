export type DadosCertificado = {
  cnpjTitular: string;
  titular: string;
  validoDe: Date;
  validoAte: Date;
  impressaoDigital: string;
};

// Le um PFX com a senha. Erro de senha ou arquivo ruim vira CertificadoInvalido.
export interface LeitorCertificado {
  ler(pfx: Buffer, senha: string): Promise<DadosCertificado>;
}
