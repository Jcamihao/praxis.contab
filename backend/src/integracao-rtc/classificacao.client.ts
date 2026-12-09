import { RtcContratoError } from './erros';
import { requisitarJson, type OpcoesCliente } from './http-com-retry';

// Consultas simultâneas à calculadora: um lote grande de itens não pode inundá-la.
export const MAX_CONSULTAS_SIMULTANEAS = 5;

// Dados abertos de classificação tributária (regime regular). `baseUrl` já traz o contexto /api.
export class ClassificacaoClient {
  private ativas = 0;
  private readonly espera: Array<() => void> = [];

  constructor(
    private readonly baseUrl: string,
    private readonly opcoes: OpcoesCliente = {},
  ) {}

  // true: existe nessa data. 404 é resposta normal (não existe), não erro.
  async classTribExiste(cClassTrib: string, data: string): Promise<boolean> {
    try {
      await this.consultar(
        `cbs-ibs/class-trib/${encodeURIComponent(cClassTrib)}`,
        { data },
      );
      return true;
    } catch (erro) {
      if (erro instanceof RtcContratoError && erro.status === 404) return false;
      throw erro;
    }
  }

  nbsValido(cClassTrib: string, nbs: string, data: string): Promise<boolean> {
    return this.valido('nbs-aplicavel', {
      cClassTrib,
      nbs,
      dataOcorrenciaFatoGerador: data,
    });
  }

  ncmValido(cClassTrib: string, ncm: string, data: string): Promise<boolean> {
    return this.valido('ncm-aplicavel', {
      cClassTrib,
      ncm,
      dataOcorrenciaFatoGerador: data,
    });
  }

  private async valido(
    caminho: string,
    parametros: Record<string, string>,
  ): Promise<boolean> {
    const resposta = await this.consultar<{ valido?: unknown } | null>(
      caminho,
      parametros,
    );
    if (typeof resposta?.valido !== 'boolean') {
      throw new RtcContratoError('REGIME_REGULAR', 200, ['RESPOSTA_INVALIDA']);
    }
    return resposta.valido;
  }

  private async consultar<T = unknown>(
    caminho: string,
    parametros: Record<string, string>,
  ): Promise<T> {
    if (this.ativas >= MAX_CONSULTAS_SIMULTANEAS) {
      await new Promise<void>((liberar) => this.espera.push(liberar));
    } else {
      this.ativas++;
    }
    try {
      return await this.requisitar<T>(caminho, parametros);
    } finally {
      // Repassa a vaga ao próximo da fila (ativas não muda) ou libera.
      const proximo = this.espera.shift();
      if (proximo) proximo();
      else this.ativas--;
    }
  }

  private requisitar<T>(
    caminho: string,
    parametros: Record<string, string>,
  ): Promise<T> {
    const query = new URLSearchParams(parametros).toString();
    return requisitarJson<T>(
      {
        calculadora: 'REGIME_REGULAR',
        metodo: 'GET',
        url: `${this.baseUrl}/calculadora/dados-abertos/classificacoes-tributarias/${caminho}?${query}`,
      },
      this.opcoes,
    );
  }
}
