import { CacheComValidade, VALIDADE_VERSAO_MS } from './cache';
import { RtcContratoError } from './erros';
import { requisitarJson, type OpcoesCliente } from './http-com-retry';

export interface ErroItemRegime {
  code?: string;
  title?: string;
  detail?: string;
}

export interface ObjetoRegime {
  nObj: number;
  estadoItem: string;
  tribCalc?: {
    IBSCBS?: {
      gIBSCBS?: {
        vIBS?: unknown;
        gIBSUF?: { memoriaCalculo?: string };
        gIBSMun?: { memoriaCalculo?: string };
        gCBS?: { vCBS?: unknown; memoriaCalculo?: string };
      };
    };
    IS?: { vIS?: unknown };
  };
  erros?: ErroItemRegime[];
}

export interface RespostaRegime {
  objetos: ObjetoRegime[];
}

// Cliente do regime regular (calculadora-rtc-regime-regular). `baseUrl` já traz o contexto /api.
export class RegimeRegularClient {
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

  calcular(corpo: unknown, operacaoId: string): Promise<RespostaRegime> {
    return requisitarJson<RespostaRegime>(
      {
        calculadora: 'REGIME_REGULAR',
        metodo: 'POST',
        url: `${this.baseUrl}/calculadora/observabilidade/regime-geral`,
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
          calculadora: 'REGIME_REGULAR',
          metodo: 'GET',
          url: `${this.baseUrl}/calculadora/dados-abertos/versao`,
        },
        this.opcoes,
      );
      return resposta.versaoApp;
    });
  }

  // Descrição do catálogo, só quando o item não trouxe detalhe. 404 vira undefined.
  descricaoErro(codigo: string): Promise<string | undefined> {
    let pendente = this.descricoes.get(codigo);
    if (!pendente) {
      pendente = requisitarJson<{ descricao?: string }>(
        {
          calculadora: 'REGIME_REGULAR',
          metodo: 'GET',
          url: `${this.baseUrl}/calculadora/observabilidade/erros?codigo=${encodeURIComponent(codigo)}`,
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
