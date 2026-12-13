// Operacao administrativa: enxerga certificados de todos os escritorios. Usada so pelo comando de rotacao.
export type ChaveDoCertificado = {
  id: string;
  idChave: string;
  dekCifrada: Buffer;
};

export interface RepositorioRotacao {
  listarChaves(): Promise<ChaveDoCertificado[]>;
  // Grava so idChave e dekCifrada, e so se a linha ainda tiver a chave e a DEK lidas (recadastro
  // concorrente troca a DEK: sobrescrever perderia o certificado novo). Devolve false se mudou.
  trocarChave(
    id: string,
    esperada: { idChave: string; dekCifrada: Buffer },
    nova: { idChave: string; dekCifrada: Buffer },
  ): Promise<boolean>;
}
