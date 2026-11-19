import { Module } from '@nestjs/common';
import { ModuloGuard } from './modulo.guard';
import { ModulosService } from './modulos.service';

@Module({
  providers: [ModulosService, ModuloGuard],
  exports: [ModulosService, ModuloGuard],
})
export class ModulosModule {}
