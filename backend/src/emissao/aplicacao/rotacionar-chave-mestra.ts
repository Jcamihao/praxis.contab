import type { ProvedorChaveMestra } from '../dominio/portas/provedor-chave-mestra';
import type { RepositorioRotacao } from '../dominio/portas/repositorio-rotacao';

export type ResultadoRotacao = { recifrados: number };

// Recifra so a DEK de cada certificado. segredoCifrado, iv e tag ficam intactos.
// Uma escrita por certificado, condicional ao idChave e a DEK lidos: reexecutar pula o que ja foi trocado.
export class RotacionarChaveMestra {
  constructor(private readonly repositorio: RepositorioRotacao) {}

  async executar(entrada: {
    de: ProvedorChaveMestra;
    para: ProvedorChaveMestra;
  }): Promise<ResultadoRotacao> {
    let recifrados = 0;
    for (const certificado of await this.repositorio.listarChaves()) {
      if (certificado.idChave === entrada.para.idChave) continue;
      const dek = await entrada.de.decifrar(certificado.dekCifrada);
      try {
        const dekNova = await entrada.para.cifrar(dek);
        const trocou = await this.repositorio.trocarChave(
          certificado.id,
          { idChave: certificado.idChave, dekCifrada: certificado.dekCifrada },
          { idChave: entrada.para.idChave, dekCifrada: dekNova },
        );
        if (trocou) recifrados += 1;
      } finally {
        dek.fill(0);
      }
    }
    return { recifrados };
  }
}
