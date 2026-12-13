import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import { ErroDominio } from '../dominio/erros';

// Traduz erro de dominio do modulo emissao para o contrato de erro da API. Mensagem fixa, nunca a do erro.
const RESPOSTAS: Record<string, { status: number; mensagem: string }> = {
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
};
const INTERNO = {
  status: 500,
  codigo: 'ERRO_INTERNO',
  mensagem: 'Erro interno. Tente novamente.',
};

@Catch(ErroDominio)
export class ErrosDominioFiltro implements ExceptionFilter {
  catch(erro: ErroDominio, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const resposta = RESPOSTAS[erro.codigo];
    if (resposta === undefined) {
      res
        .status(INTERNO.status)
        .json({ codigo: INTERNO.codigo, mensagem: INTERNO.mensagem });
      return;
    }
    res
      .status(resposta.status)
      .json({ codigo: erro.codigo, mensagem: resposta.mensagem });
  }
}
