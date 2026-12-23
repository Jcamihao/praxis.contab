import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Res,
  UseFilters,
} from '@nestjs/common';
import type { Response } from 'express';
import { UsuarioAtual, type UsuarioAutenticado } from '../../auth';
import { ModuloRequerido } from '../../modulos';
import { BaixarDocumento } from '../aplicacao/baixar-documento';
import { ConsultarEmissao } from '../aplicacao/consultar-emissao';
import { EmitirNfse } from '../aplicacao/emitir-nfse';
import { SolicitarCancelamento } from '../aplicacao/solicitar-cancelamento';
import { PedidoNaoEncontrado } from '../dominio/erros';
import type { TipoDocumento } from '../dominio/portas/repositorio-documentos';
import {
  CancelarNfseDto,
  EmitirNfseDto,
  ListarEmissoesQuery,
} from './emissoes.dto';
import { ErrosDominioFiltro } from './erros-dominio.filtro';

// A identidade do escritorio vem so do token: nada de escritorioId no corpo ou na URL.
@Controller('emissoes')
@ModuloRequerido('emissao')
@UseFilters(ErrosDominioFiltro)
export class EmissoesController {
  constructor(
    private readonly emitir: EmitirNfse,
    private readonly consultar: ConsultarEmissao,
    private readonly baixar: BaixarDocumento,
    private readonly cancelar: SolicitarCancelamento,
  ) {}

  @Post()
  @HttpCode(202)
  emitirNota(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @Headers('idempotency-key') chave: string | undefined,
    @Body() dto: EmitirNfseDto,
  ) {
    // Chave ausente vira string vazia: o dominio recusa com CHAVE_IDEMPOTENCIA_INVALIDA.
    return this.emitir.executar({
      escritorioId: usuario.escritorioId,
      chaveIdempotencia: chave ?? '',
      clienteId: dto.clienteId,
      simples: dto.simples,
      inscricaoMunicipal: dto.inscricaoMunicipal,
      tomador: dto.tomador ?? undefined,
      servico: dto.servico,
      competencia: dto.competencia,
    });
  }

  @Get(':id')
  obter(@UsuarioAtual() usuario: UsuarioAutenticado, @Param('id') id: string) {
    return this.consultar.obter(usuario.escritorioId, id);
  }

  // Tipo so aceita xml|pdf (minusculo): qualquer outro valor e tratado como nao encontrado.
  @Get(':id/documentos/:tipo')
  async baixarDocumento(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @Param('id') id: string,
    @Param('tipo') tipoBruto: string,
    @Res() res: Response,
  ): Promise<void> {
    const tipo: TipoDocumento | null =
      tipoBruto === 'xml' ? 'XML' : tipoBruto === 'pdf' ? 'PDF' : null;
    if (tipo === null) throw new PedidoNaoEncontrado();
    const doc = await this.baixar.executar({
      escritorioId: usuario.escritorioId,
      pedidoId: id,
      tipo,
    });
    res.setHeader('Content-Type', doc.tipoMime);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${doc.nomeArquivo}"`,
    );
    res.send(doc.conteudo);
  }

  @Get()
  listar(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @Query() filtro: ListarEmissoesQuery,
  ) {
    return this.consultar.listar(usuario.escritorioId, {
      clienteId: filtro.clienteId,
      cursor: filtro.cursor,
      limite: filtro.limite,
    });
  }

  // Aceita o pedido de cancelamento (202): o evento sai pelo worker, como na emissao.
  @Post(':id/cancelamento')
  @HttpCode(202)
  cancelarNota(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @Param('id') id: string,
    @Headers('idempotency-key') chave: string | undefined,
    @Body() dto: CancelarNfseDto,
  ) {
    // Chave ausente vira string vazia: o dominio recusa com CHAVE_IDEMPOTENCIA_INVALIDA.
    return this.cancelar.executar({
      escritorioId: usuario.escritorioId,
      pedidoId: id,
      chaveIdempotencia: chave ?? '',
      motivoCodigo: dto.motivoCodigo,
      justificativa: dto.justificativa,
    });
  }
}
