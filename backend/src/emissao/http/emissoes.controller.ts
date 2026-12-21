import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  UseFilters,
} from '@nestjs/common';
import { UsuarioAtual, type UsuarioAutenticado } from '../../auth';
import { ModuloRequerido } from '../../modulos';
import { ConsultarEmissao } from '../aplicacao/consultar-emissao';
import { EmitirNfse } from '../aplicacao/emitir-nfse';
import { EmitirNfseDto, ListarEmissoesQuery } from './emissoes.dto';
import { ErrosDominioFiltro } from './erros-dominio.filtro';

// A identidade do escritorio vem so do token: nada de escritorioId no corpo ou na URL.
@Controller('emissoes')
@ModuloRequerido('emissao')
@UseFilters(ErrosDominioFiltro)
export class EmissoesController {
  constructor(
    private readonly emitir: EmitirNfse,
    private readonly consultar: ConsultarEmissao,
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
}
