// Quem guarda a chave mestra do ambiente. Hoje: variavel de ambiente (infra/chaves). Um KMS entra como outra implementacao.
export interface ProvedorChaveMestra {
  readonly idChave: string;
  cifrar(dek: Buffer): Promise<Buffer>;
  decifrar(dekCifrada: Buffer): Promise<Buffer>;
}
