// Envelope cifrado (AES-256-GCM com DEK propria). Tipo fica no dominio; a implementacao esta em infra/chaves.
export type EnvelopeCifrado = {
  idChave: string;
  dekCifrada: Buffer;
  iv: Buffer;
  tag: Buffer;
  dados: Buffer;
};
