import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { readFile, unlink } from 'fs/promises';
import { UsuarioAtual, type UsuarioAutenticado } from '../../auth';
import { ErroApi } from '../../comum';
import { ModuloRequerido } from '../../modulos';
import { CadastrarCertificado } from '../aplicacao/cadastrar-certificado';
import { ConsultarCertificado } from '../aplicacao/consultar-certificado';
import type { LeitorCliente } from '../dominio/portas/leitor-cliente';
import { LEITOR_CLIENTE } from '../tokens';
import { CadastrarCertificadoDto } from './certificados.dto';
import { ErrosDominioFiltro } from './erros-dominio.filtro';
import {
  type ArquivoRecebido,
  UploadCertificadoInterceptor,
} from './upload-certificado.interceptor';

// Nunca devolve PFX, senha, chave privada nem o envelope. So o resumo publico.
@Controller('clientes/:clienteId/certificado')
@ModuloRequerido('emissao')
@UseFilters(ErrosDominioFiltro)
export class CertificadosController {
  constructor(
    private readonly cadastrarCertificado: CadastrarCertificado,
    private readonly consultarCertificado: ConsultarCertificado,
    @Inject(LEITOR_CLIENTE) private readonly clientes: LeitorCliente,
  ) {}

  @Post()
  @UseInterceptors(UploadCertificadoInterceptor)
  async enviar(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @Param('clienteId') clienteId: string,
    @UploadedFile() arquivo: ArquivoRecebido | undefined,
    @Body() dto: CadastrarCertificadoDto,
  ) {
    try {
      const cnpjCliente = await this.cnpjDoCliente(
        usuario.escritorioId,
        clienteId,
      );
      if (arquivo === undefined) {
        throw new ErroApi(400, 'VALIDACAO', 'Dados inválidos.');
      }
      const pfx = await readFile(arquivo.path);
      try {
        return await this.cadastrarCertificado.executar({
          escritorioId: usuario.escritorioId,
          clienteId,
          cnpjCliente,
          pfx,
          senha: dto.senha,
        });
      } finally {
        pfx.fill(0);
      }
    } finally {
      if (arquivo !== undefined) {
        await unlink(arquivo.path).catch(() => undefined);
      }
    }
  }

  @Get()
  async consultar(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @Param('clienteId') clienteId: string,
  ) {
    await this.cnpjDoCliente(usuario.escritorioId, clienteId);
    return this.consultarCertificado.executar(usuario.escritorioId, clienteId);
  }

  // Cliente de outro escritorio (ou inexistente) = 404, igual ao clientes.controller.
  private async cnpjDoCliente(
    escritorioId: string,
    clienteId: string,
  ): Promise<string> {
    const cliente = await this.clientes.obter(escritorioId, clienteId);
    if (cliente === null) {
      throw new ErroApi(404, 'NAO_ENCONTRADO', 'Não encontrado.');
    }
    return cliente.cnpj;
  }
}
