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

  calcular(corpo: unknown, operacaoId: string): Promise<RespostaSimples> {
    return requisitarJson<RespostaSimples>(
      {
        calculadora: 'SIMPLES_NACIONAL',
        metodo: 'POST',
        url: `${this.baseUrl}/calculadora/observabilidade/simples-nacional`,
        corpo,
        operacaoId,
      },
      this.opcoes,
    );
  }

  versao(): Promise<string> {
    return this.versaoCache.obter(async () => {
      const resposta = await requisitarJson<{ versaoApp: string }>(
        {
          calculadora: 'SIMPLES_NACIONAL',
          metodo: 'GET',
          url: `${this.baseUrl}/versao`,
        },
        this.opcoes,
      );
      return resposta.versaoApp;
    });
  }

  descricaoErro(codigo: string): Promise<string | undefined> {
    let pendente = this.descricoes.get(codigo);
    if (!pendente) {
      pendente = requisitarJson<{ descricao?: string }>(
        {
          calculadora: 'SIMPLES_NACIONAL',
          metodo: 'GET',
          url: `${this.baseUrl}/calculadora/observabilidade/simples-nacional/erros?codigo=${encodeURIComponent(codigo)}`,
        },
        this.opcoes,
      )
        .then((r) => r.descricao)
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
