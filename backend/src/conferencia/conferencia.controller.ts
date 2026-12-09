import {
  Controller,
  Get,
  Post,
  Param,
  HttpCode,
  Res,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { unlink } from 'fs/promises';
import { UsuarioAtual, type UsuarioAutenticado } from '../auth';
import { ModuloRequerido } from '../modulos';
import { ConferenciaService } from './conferencia.service';
import { ConsultaService } from './consulta.service';
import { UploadInterceptor } from './upload.interceptor';

@Controller('conferencias')
@ModuloRequerido('conferencia')
export class ConferenciaController {
  constructor(
    private readonly conferencia: ConferenciaService,
    private readonly consulta: ConsultaService,
  ) {}
  @Post()
  @UseInterceptors(UploadInterceptor)
  async criar(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @UploadedFiles()
    arquivos: { originalname: string; path: string; hash: string }[] = [],
  ) {
    try {
      return await this.conferencia.criar(
        usuario.escritorioId,
        arquivos.map((a) => ({
          nome: a.originalname,
          caminho: a.path,
          hash: a.hash,
        })),
      );
    } finally {
      await Promise.all(
        arquivos.map((a) => unlink(a.path).catch(() => undefined)),
      );
    }
  }
  @Get() listar(@UsuarioAtual() usuario: UsuarioAutenticado) {
    return this.consulta.listar(usuario.escritorioId);
  }
  @Get(':id/export.csv') async csv(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const csv = await this.consulta.csv(usuario.escritorioId, id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="conferencia.csv"',
    );
    return csv;
  }
  @Get(':id') detalhe(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @Param('id') id: string,
  ) {
    return this.consulta.detalhe(usuario.escritorioId, id);
  }
  @Post(':id/documentos/:docId/reprocessar')
  @HttpCode(202)
  async reprocessar(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @Param('id') id: string,
    @Param('docId') docId: string,
  ): Promise<void> {
    await this.conferencia.reprocessar(usuario.escritorioId, id, docId);
  }
}
