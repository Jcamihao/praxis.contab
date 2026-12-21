import type { ArgumentsHost } from '@nestjs/common';
import {
  CertificadoInvalido,
  CertificadoNaoCadastrado,
  CertificadoVencido,
  ChaveIdempotenciaInvalida,
  ChaveMestraAusente,
  ClienteNaoEncontrado,
  CnpjDoCertificadoDiferente,
  CursorInvalido,
  ErroDominio,
  IdempotencyKeyReutilizada,
  PedidoNaoEncontrado,
  PrestadorDiferenteDoCliente,
  RegimeNaoSuportado,
} from '../dominio/erros';
import { DpsInvalida } from '../dominio/dps';
import { ErrosDominioFiltro } from './erros-dominio.filtro';

type Resposta = { status: number; corpo: unknown };

class ErroSemTraducao extends ErroDominio {
  readonly codigo = 'CODIGO_NOVO_SEM_TRADUCAO';
}

function responder(erro: ErroDominio): Resposta {
  const resposta: Resposta = { status: 0, corpo: undefined };
  const res = {
    status: (codigo: number) => ({
      json: (corpo: unknown) => {
        resposta.status = codigo;
        resposta.corpo = corpo;
      },
    }),
  };
  const host = {
    switchToHttp: () => ({ getResponse: () => res }),
  } as unknown as ArgumentsHost;
  new ErrosDominioFiltro().catch(erro, host);
  return resposta;
}

describe('ErrosDominioFiltro', () => {
  it.each([
    [
      'CHAVE_IDEMPOTENCIA_INVALIDA',
      new ChaveIdempotenciaInvalida(),
      400,
      'CHAVE_IDEMPOTENCIA_INVALIDA',
    ],
    [
      'IDEMPOTENCY_KEY_REUTILIZADA',
      new IdempotencyKeyReutilizada(),
      409,
      'IDEMPOTENCY_KEY_REUTILIZADA',
    ],
    [
      'CLIENTE_NAO_ENCONTRADO',
      new ClienteNaoEncontrado(),
      404,
      'NAO_ENCONTRADO',
    ],
    ['PEDIDO_NAO_ENCONTRADO', new PedidoNaoEncontrado(), 404, 'NAO_ENCONTRADO'],
    [
      'PRESTADOR_DIFERENTE_DO_CLIENTE',
      new PrestadorDiferenteDoCliente(),
      422,
      'PRESTADOR_DIFERENTE_DO_CLIENTE',
    ],
    [
      'REGIME_NAO_SUPORTADO',
      new RegimeNaoSuportado(),
      422,
      'REGIME_NAO_SUPORTADO',
    ],
    ['CURSOR_INVALIDO', new CursorInvalido(), 400, 'VALIDACAO'],
    [
      'CERTIFICADO_VENCIDO',
      new CertificadoVencido(),
      409,
      'CERTIFICADO_VENCIDO',
    ],
    [
      'CERTIFICADO_NAO_CADASTRADO',
      new CertificadoNaoCadastrado(),
      404,
      'CERTIFICADO_NAO_CADASTRADO',
    ],
    [
      'CERTIFICADO_INVALIDO',
      new CertificadoInvalido(),
      422,
      'CERTIFICADO_INVALIDO',
    ],
    ['CNPJ_DIFERENTE', new CnpjDoCertificadoDiferente(), 422, 'CNPJ_DIFERENTE'],
    [
      'CHAVE_MESTRA_AUSENTE',
      new ChaveMestraAusente(),
      503,
      'CHAVE_MESTRA_AUSENTE',
    ],
  ])('%s', (_nome, erro, status, codigo) => {
    const resposta = responder(erro);

    expect(resposta.status).toBe(status);
    expect(resposta.corpo).toEqual({
      codigo,
      mensagem: expect.any(String) as string,
    });
  });

  it('a mensagem traduzida e fixa: nunca ecoa a mensagem do erro', () => {
    const erro = new CertificadoInvalido();

    const corpo = responder(erro).corpo as { mensagem: string };

    expect(corpo.mensagem).not.toBe(erro.message);
    expect(JSON.stringify(corpo)).not.toContain('arquivo corrompido');
  });

  it('DPS_INVALIDA devolve so os nomes dos campos, sem valores', () => {
    const erro = new DpsInvalida([
      'prestador.cnpj: invalido',
      'servico.valor: ausente',
    ]);

    const resposta = responder(erro);

    expect(resposta.status).toBe(422);
    expect(resposta.corpo).toEqual({
      codigo: 'DPS_INVALIDA',
      mensagem: expect.any(String) as string,
      campos: ['prestador.cnpj', 'servico.valor'],
    });
    expect(JSON.stringify(resposta.corpo)).not.toContain('invalido');
  });

  it('codigo de dominio sem traducao vira 500 generico, sem vazar a mensagem', () => {
    const erro = new ErroSemTraducao('segredo-123');

    const resposta = responder(erro);

    expect(resposta.status).toBe(500);
    expect(resposta.corpo).toEqual({
      codigo: 'ERRO_INTERNO',
      mensagem: 'Erro interno. Tente novamente.',
    });
    expect(JSON.stringify(resposta.corpo)).not.toContain('segredo');
  });
});
