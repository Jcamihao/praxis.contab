import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { MODULO_REQUERIDO, ModuloGuard } from './modulo.guard';

// Exige que o escritorio tenha o modulo ativo. Um decorator so: metadado + guard na rota.
export const ModuloRequerido = (modulo: string) =>
  applyDecorators(
    SetMetadata(MODULO_REQUERIDO, modulo),
    UseGuards(ModuloGuard),
  );
