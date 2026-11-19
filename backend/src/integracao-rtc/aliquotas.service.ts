import { RtcContratoError } from './erros';
import { requisitarJson, type OpcoesCliente } from './http-com-retry';

export interface AliquotasNominais {
  cbs: number;
  ibsEstadual: number;
  ibsMunicipal: number;
}

// Alíquotas de referência da calculadora (dados abertos do regime regular), em cache por
// (data, codigoUf, municipio): uma chamada por endpoint para a operação inteira.
export class AliquotasService {
  private readonly cache = new Map<string, Promise<AliquotasNominais>>();

  constructor(
    private readonly baseUrl: string,
    private readonly opcoes: OpcoesCliente = {},
  ) {}

  obter(
    data: string,
    codigoUf: number,
    municipio: number,
  ): Promise<AliquotasNominais> {
    const chave = `${data}|${codigoUf}|${municipio}`;
    let pendente = this.cache.get(chave);
    if (!pendente) {
      pendente = Promise.all([
        this.consultar('aliquota-uniao', { data }),
        this.consultar('aliquota-uf', { codigoUf: String(codigoUf), data }),
        this.consultar('aliquota-municipio', {
          codigoMunicipio: String(municipio),
          data,
        }),
      ]).then(([cbs, ibsEstadual, ibsMunicipal]) => ({
        cbs,
        ibsEstadual,
        ibsMunicipal,
      }));
      pendente.catch(() => this.cache.delete(chave));
      this.cache.set(chave, pendente);
    }
    return pendente;
  }

  private async consultar(
    caminho: string,
    parametros: Record<string, string>,
  ): Promise<number> {
    const query = new URLSearchParams(parametros).toString();
    const resposta = await requisitarJson<{
      aliquotaReferencia?: unknown;
    } | null>(
      {
        calculadora: 'REGIME_REGULAR',
        metodo: 'GET',
        url: `${this.baseUrl}/calculadora/dados-abertos/${caminho}?${query}`,
      },
      this.opcoes,
    );
    if (typeof resposta?.aliquotaReferencia !== 'number') {
      throw new RtcContratoError('REGIME_REGULAR', 200, ['ALIQUOTA_AUSENTE']);
    }
    return resposta.aliquotaReferencia;
  }
}
