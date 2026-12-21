import { mkdtempSync } from 'fs';
import { createWriteStream } from 'fs';
import { unlink } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { randomUUID } from 'crypto';
import { pipeline } from 'stream/promises';
import type { Readable } from 'stream';
import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { catchError } from 'rxjs';
import { ErroApi } from '../../comum';

// PFX de A1 tem poucos KB. Acima disso o envio e recusado pelo multer (nao truncado).
export const TAMANHO_MAXIMO_PFX = 512 * 1024;

let diretorio: string | undefined;
// Diretorio criado com mkdtemp (modo 0700): so o processo le o que ficar nele.
export function diretorioPrivado(): string {
  diretorio ??= mkdtempSync(join(tmpdir(), 'praxis-contab-cert-'));
  return diretorio;
}

const armazenamentoPrivado = {
  _handleFile(
    _req: unknown,
    arquivo: { stream: Readable },
    cb: (erro: Error | null, resultado?: { path: string }) => void,
  ) {
    const path = join(diretorioPrivado(), randomUUID());
    pipeline(
      arquivo.stream,
      createWriteStream(path, { flags: 'wx', mode: 0o600 }),
    ).then(
      () => cb(null, { path }),
      (erro: Error) => {
        void unlink(path).catch(() => undefined);
        cb(erro);
      },
    );
  },
  _removeFile(
    _req: unknown,
    arquivo: { path: string },
    cb: (erro: NodeJS.ErrnoException | null) => void,
  ) {
    void unlink(arquivo.path).then(
      () => cb(null),
      (erro: NodeJS.ErrnoException) => cb(erro.code === 'ENOENT' ? null : erro),
    );
  },
};

export type ArquivoRecebido = { path: string };

const Base = FileInterceptor('arquivo', {
  storage: armazenamentoPrivado,
  limits: { files: 1, fields: 1, fileSize: TAMANHO_MAXIMO_PFX, parts: 3 },
});

// Interceptor de upload do PFX: traduz o limite de tamanho e remove o arquivo se a rota falhar antes do fim.
@Injectable()
export class UploadCertificadoInterceptor extends Base {
  async intercept(context: ExecutionContext, next: CallHandler) {
    try {
      const fluxo = await super.intercept(context, next);
      return fluxo.pipe(
        catchError((erro: unknown) => this.descartarEPropagar(context, erro)),
      );
    } catch (erro) {
      if (erro instanceof HttpException && erro.getStatus() === 413) {
        throw new ErroApi(
          413,
          'ARQUIVO_GRANDE',
          'Arquivo do certificado grande demais.',
        );
      }
      throw erro;
    }
  }

  // Erro de pipe (ex.: DTO invalido) chega depois do upload e pula o finally da rota: o arquivo sai aqui, antes da resposta.
  private async descartarEPropagar(
    context: ExecutionContext,
    erro: unknown,
  ): Promise<never> {
    const req = context.switchToHttp().getRequest<{ file?: ArquivoRecebido }>();
    if (req.file !== undefined) {
      await unlink(req.file.path).catch(() => undefined);
    }
    throw erro;
  }
}
