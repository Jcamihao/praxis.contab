import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { ErroApi } from './erro-api';

const PADRAO_HTTP: Record<number, { codigo: string; mensagem: string }> = {
  400: { codigo: 'VALIDACAO', mensagem: 'Dados inválidos.' },
  401: { codigo: 'NAO_AUTENTICADO', mensagem: 'Sessão ausente ou expirada.' },
  403: { codigo: 'PROIBIDO', mensagem: 'Acesso negado.' },
  404: { codigo: 'NAO_ENCONTRADO', mensagem: 'Não encontrado.' },
  429: {
    codigo: 'RATE_LIMIT',
    mensagem: 'Muitas tentativas. Tente mais tarde.',
  },
};

// Unico formato de erro da API. Nunca devolve stack, nome de classe nem detalhe interno.
@Catch()
export class FiltroErros implements ExceptionFilter {
  private readonly log = new Logger('Erros');

  catch(erro: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();

    if (erro instanceof ErroApi) {
      res.status(erro.getStatus()).json(erro.getResponse());
      return;
    }
    if (erro instanceof HttpException) {
      const status = erro.getStatus();
      const padrao = PADRAO_HTTP[status] ?? {
        codigo: 'ERRO_HTTP',
        mensagem: 'Requisição recusada.',
      };
      res.status(status).json(padrao);
      return;
    }
    // Erros do body-parser: JSON que nao parseia = 400 (contrato); corpo acima do limite = 413.
    const tipoBody =
      typeof erro === 'object' && erro !== null
        ? (erro as { type?: unknown }).type
        : undefined;
    if (tipoBody === 'entity.parse.failed') {
      res.status(400).json(PADRAO_HTTP[400]);
      return;
    }
    if (tipoBody === 'entity.too.large') {
      res.status(413).json({
        codigo: 'CORPO_GRANDE',
        mensagem: 'Corpo da requisição grande demais.',
      });
      return;
    }
    // So o nome da classe vai para o log: mensagem e stack podem conter dado sensivel.
    this.log.error(
      `erro nao tratado: ${erro instanceof Error ? erro.name : 'desconhecido'}`,
    );
    res.status(500).json({
      codigo: 'ERRO_INTERNO',
      mensagem: 'Erro interno. Tente novamente.',
    });
  }
}
