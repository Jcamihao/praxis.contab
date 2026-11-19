import { CacheComValidade, VALIDADE_VERSAO_MS } from './cache';
import { RtcContratoError } from './erros';
import { requisitarJson, type OpcoesCliente } from './http-com-retry';

export interface ErroItemSimples {
  code?: string;
  title?: string;
  detail?: string;
}

export interface ObjetoSimples {
  nObj: number;
  estadoItem: string;
  tribCalc?: {
    vIBSSN?: unknown;
    vCBSSN?: unknown;
    IS?: { valor?: unknown };
  };
  erros?: ErroItemSimples[];
}

export interface RespostaSimples {
  objetos: ObjetoSimples[];
}

// Cliente do Simples Nacional (calculadora-rtc-simples-nacional). `baseUrl` já traz o contexto /api.
export class SimplesNacionalClient {
  private readonly versaoCache: CacheComValidade<string>;
  private readonly descricoes = new Map<string, Promise<string | undefined>>();

  constructor(
    private readonly baseUrl: string,
    private readonly opcoes: OpcoesCliente = {},
  ) {
    this.versaoCache = new CacheComValidade(
      VALIDADE_VERSAO_MS,
      opcoes.agora ?? Date.now,
    );
  }

  async calcular(corpo: unknown, operacaoId: string): Promise<RespostaSimples> {
    const resposta = await requisitarJson<RespostaSimples | null>(
      {
        calculadora: 'SIMPLES_NACIONAL',
        metodo: 'POST',
        url: `${this.baseUrl}/calculadora/observabilidade/simples-nacional`,
        corpo,
        operacaoId,
      },
      this.opcoes,
    );
    // 200 com formato inesperado nunca vira sucesso vazio.
    if (!Array.isArray(resposta?.objetos)) {
      throw new RtcContratoError('SIMPLES_NACIONAL', 200, [
        'RESPOSTA_INVALIDA',
      ]);
    }
    return resposta;
  }

  versao(): Promise<string> {
    return this.versaoCache.obter(async () => {
      const resposta = await requisitarJson<{ versaoApp?: unknown } | null>(
        {
          calculadora: 'SIMPLES_NACIONAL',
          metodo: 'GET',
          url: `${this.baseUrl}/versao`,
        },
        this.opcoes,
      );
      if (typeof resposta?.versaoApp !== 'string' || !resposta.versaoApp) {
        throw new RtcContratoError('SIMPLES_NACIONAL', 200, [
          'VERSAO_INVALIDA',
        ]);
      }
      return resposta.versaoApp;
    });
  }

  descricaoErro(codigo: string): Promise<string | undefined> {
    let pendente = this.descricoes.get(codigo);
    if (!pendente) {
      pendente = requisitarJson<{ descricao?: unknown } | null>(
        {
          calculadora: 'SIMPLES_NACIONAL',
          metodo: 'GET',
          url: `${this.baseUrl}/calculadora/observabilidade/simples-nacional/erros?codigo=${encodeURIComponent(codigo)}`,
        },
        this.opcoes,
      )
        .then((r) =>
          typeof r?.descricao === 'string' ? r.descricao : undefined,
        )
        .catch((erro: unknown) => {
          if (erro instanceof RtcContratoError && erro.status === 404) {
            return undefined;
          }
          this.descricoes.delete(codigo);
          throw erro;
        });
      this.descricoes.set(codigo, pendente);
    }
    return pendente;
  }
}
