import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ErroApi } from '../comum';
import { uploadStorage } from './upload.storage';

const Base = FilesInterceptor('arquivos[]', 201, {
  storage: uploadStorage,
  limits: { files: 201, fields: 0, parts: 202 },
});

@Injectable()
export class UploadInterceptor extends Base {
  async intercept(context: ExecutionContext, next: CallHandler) {
    try {
      return await super.intercept(context, next);
    } catch (erro) {
      if (
        erro instanceof BadRequestException &&
        erro.message === 'Too many files'
      ) {
        throw new ErroApi(
          413,
          'LIMITE_ARQUIVOS',
          'O envio aceita no máximo 200 arquivos.',
        );
      }
      throw erro;
    }
  }
}
