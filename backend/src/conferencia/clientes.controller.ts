import { Body, Controller, Get, Post } from '@nestjs/common';
import { UsuarioAtual, type UsuarioAutenticado } from '../auth';
import { ModuloRequerido } from '../modulos';
import { CriarClienteDto } from './clientes.dto';
import { ClientesService } from './clientes.service';

@Controller('clientes')
@ModuloRequerido('conferencia')
export class ClientesController {
  constructor(private readonly clientes: ClientesService) {}
  @Get() listar(@UsuarioAtual() usuario: UsuarioAutenticado) {
    return this.clientes.listar(usuario.escritorioId);
  }
  @Post() criar(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @Body() dto: CriarClienteDto,
  ) {
    return this.clientes.criar(usuario.escritorioId, dto);
  }
}
