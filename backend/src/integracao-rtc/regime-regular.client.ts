import { CacheComValidade, VALIDADE_VERSAO_MS } from './cache';
import { RtcContratoError } from './erros';
import { requisitarJson, type OpcoesCliente } from './http-com-retry';
import type { BaseNfse } from './tipos';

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
      memoriaCalculo?: { cbs?: string; ibsUF?: string; ibsMun?: string };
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

  async calcular(corpo: unknown, operacaoId: string): Promise<RespostaRegime> {
    const resposta = await requisitarJson<RespostaRegime | null>(
      {
        calculadora: 'REGIME_REGULAR',
        metodo: 'POST',
        url: `${this.baseUrl}/calculadora/observabilidade/regime-geral`,
        corpo,
        operacaoId,
      },
      this.opcoes,
    );
    // 200 com formato inesperado nunca vira sucesso vazio.
    if (!Array.isArray(resposta?.objetos)) {
      throw new RtcContratoError('REGIME_REGULAR', 200, ['RESPOSTA_INVALIDA']);
    }
    return resposta;
  }

  async baseNfse(
    anoFatoGerador: number,
    base: BaseNfse,
    operacaoId: string,
  ): Promise<string> {
    // Preserva o texto do número JSON: JSON.parse converteria o decimal para float.
    const resposta = await requisitarJson<string>(
      {
        calculadora: 'REGIME_REGULAR',
        metodo: 'POST',
        url: `${this.baseUrl}/calculadora/nfse/base-calculo`,
        corpo: { anoFatoGerador, ...base },
        operacaoId,
        interpretarResposta: (texto) => {
          const match =
            /^\s*\{\s*"baseCalculo"\s*:\s*(?:"(\d+(?:\.\d+)?)"|(\d+(?:\.\d+)?))\s*\}\s*$/.exec(
              texto,
            );
          if (!match) throw new Error('Resposta de base inválida');
          return match[1] ?? match[2];
        },
      },
      this.opcoes,
    );
    return resposta;
  }

  versao(): Promise<string> {
    return this.versaoCache.obter(async () => {
      const resposta = await requisitarJson<{ versaoApp?: unknown } | null>(
        {
          calculadora: 'REGIME_REGULAR',
          metodo: 'GET',
          url: `${this.baseUrl}/calculadora/dados-abertos/versao`,
        },
        this.opcoes,
      );
      if (typeof resposta?.versaoApp !== 'string' || !resposta.versaoApp) {
        throw new RtcContratoError('REGIME_REGULAR', 200, ['VERSAO_INVALIDA']);
      }
      return resposta.versaoApp;
    });
  }

  // Descrição do catálogo, só quando o item não trouxe detalhe. 404 vira undefined.
  descricaoErro(codigo: string): Promise<string | undefined> {
    let pendente = this.descricoes.get(codigo);
    if (!pendente) {
      pendente = requisitarJson<{ descricao?: unknown } | null>(
        {
          calculadora: 'REGIME_REGULAR',
          metodo: 'GET',
          url: `${this.baseUrl}/calculadora/observabilidade/erros?codigo=${encodeURIComponent(codigo)}`,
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
