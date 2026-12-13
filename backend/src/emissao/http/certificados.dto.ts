import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CadastrarCertificadoDto {
  @IsString() @IsNotEmpty() @MaxLength(256) senha!: string;
}
