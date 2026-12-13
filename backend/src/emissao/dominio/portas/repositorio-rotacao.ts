// Operacao administrativa: enxerga certificados de todos os escritorios. Usada so pelo comando de rotacao.
export type ChaveDoCertificado = {
  id: string;
  idChave: string;
  dekCifrada: Buffer;
};

export interface RepositorioRotacao {
  listarChaves(): Promise<ChaveDoCertificado[]>;
  // Grava so idChave e dekCifrada, e so se a chave ainda for `idChaveEsperada`. Devolve false se mudou.
  trocarChave(
    id: string,
    idChaveEsperada: string,
    nova: { idChave: string; dekCifrada: Buffer },
  ): Promise<boolean>;
}
