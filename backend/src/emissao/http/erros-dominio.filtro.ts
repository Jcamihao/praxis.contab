import { ArgumentsHost, Catch, ExceptionFilter, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { DpsInvalida } from '../dominio/dps';
import { ErroDominio } from '../dominio/erros';

type Traducao = { status: number; mensagem: string; codigo?: string };

// Tabela unica: erro de dominio -> HTTP. Mensagem sempre fixa, nunca a do erro.
// "codigo" so existe quando o publico difere do codigo de dominio.
const TRADUCOES: Record<string, Traducao> = {
  CERTIFICADO_INVALIDO: {
    status: 422,
    mensagem: 'Certificado inválido ou senha incorreta.',
  },
  CERTIFICADO_VENCIDO: { status: 409, mensagem: 'Certificado vencido.' },
  CNPJ_DIFERENTE: {
    status: 422,
    mensagem: 'O CNPJ do certificado não é o do cliente.',
  },
  CERTIFICADO_NAO_CADASTRADO: {
    status: 404,
    mensagem: 'Certificado não cadastrado para este cliente.',
  },
  CHAVE_MESTRA_AUSENTE: {
    status: 503,
    mensagem: 'Cofre de certificados indisponível neste ambiente.',
  },
  CHAVE_IDEMPOTENCIA_INVALIDA: {
    status: 400,
    mensagem: 'Chave de idempotência inválida.',
  },
  IDEMPOTENCY_KEY_REUTILIZADA: {
    status: 409,
    mensagem: 'Chave de idempotência já usada com outro conteúdo.',
  },
  DPS_INVALIDA: { status: 422, mensagem: 'Dados da nota inválidos.' },
  CLIENTE_NAO_ENCONTRADO: {
    status: 404,
    mensagem: 'Não encontrado.',
    codigo: 'NAO_ENCONTRADO',
  },
  PEDIDO_NAO_ENCONTRADO: {
    status: 404,
    mensagem: 'Não encontrado.',
    codigo: 'NAO_ENCONTRADO',
  },
  PRESTADOR_DIFERENTE_DO_CLIENTE: {
    status: 422,
    mensagem: 'O prestador da nota não é o cliente.',
  },
  REGIME_NAO_SUPORTADO: {
    status: 422,
    mensagem: 'Regime do cliente não suportado: só Simples Nacional.',
  },
  CURSOR_INVALIDO: {
    status: 400,
    mensagem: 'Dados inválidos.',
    codigo: 'VALIDACAO',
  },
  PEDIDO_NAO_AUTORIZADO: {
    status: 409,
    mensagem: 'Documento indisponível: o pedido ainda não foi autorizado.',
    codigo: 'CONFLITO',
  },
  GERACAO_PDF_FALHOU: {
    status: 502,
    mensagem: 'Gerador de PDF indisponível. Tente novamente.',
    codigo: 'GERACAO_PDF_FALHOU',
  },
  GERADOR_PDF_NAO_CONFIGURADO: {
    status: 503,
    mensagem: 'Gerador de PDF indisponível neste ambiente.',
    codigo: 'GERADOR_PDF_NAO_CONFIGURADO',
  },
  CANCELAMENTO_INVALIDO: {
    status: 400,
    mensagem: 'Dados do cancelamento inválidos.',
    codigo: 'VALIDACAO',
  },
  PEDIDO_NAO_CANCELAVEL: {
    status: 409,
    mensagem: 'Cancelamento indisponível para este pedido.',
    codigo: 'CONFLITO',
  },
};
const INTERNO = {
  status: 500,
  codigo: 'ERRO_INTERNO',
  mensagem: 'Erro interno. Tente novamente.',
};

@Catch(ErroDominio)
export class ErrosDominioFiltro implements ExceptionFilter {
  private readonly log = new Logger('ErrosEmissao');

  catch(erro: ErroDominio, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const traducao = TRADUCOES[erro.codigo];
    if (traducao === undefined) {
      // So o codigo do erro vai para o log: a mensagem pode citar dado sensivel.
      this.log.error(`erro de dominio sem traducao: ${erro.codigo}`);
      res
        .status(INTERNO.status)
        .json({ codigo: INTERNO.codigo, mensagem: INTERNO.mensagem });
      return;
    }
    res.status(traducao.status).json({
      codigo: traducao.codigo ?? erro.codigo,
      mensagem: traducao.mensagem,
      ...camposDe(erro),
    });
  }
}

// So os nomes dos campos invalidos: os valores enviados nunca voltam na resposta.
function camposDe(erro: ErroDominio): { campos?: string[] } {
  if (!(erro instanceof DpsInvalida)) return {};
  const nomes = erro.motivos.map((motivo) => motivo.split(':')[0]);
  return { campos: [...new Set(nomes)] };
}
