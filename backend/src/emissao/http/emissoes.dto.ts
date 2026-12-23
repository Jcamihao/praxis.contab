import { Type } from 'class-transformer';
import {
  IsDefined,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export const LIMITE_PADRAO = 20;
export const LIMITE_MAXIMO = 100;

class EnderecoTomadorDto {
  @IsInt() municipio!: number;
  @IsString() @MaxLength(8) cep!: string;
  @IsString() @MaxLength(255) logradouro!: string;
  @IsString() @MaxLength(60) numero!: string;
  @IsString() @MaxLength(60) bairro!: string;
}

class TomadorDto {
  @IsString() @MaxLength(14) documento!: string;
  @IsString() @MaxLength(300) nome!: string;
  @IsOptional()
  @ValidateNested()
  @Type(() => EnderecoTomadorDto)
  endereco?: EnderecoTomadorDto;
}

class ServicoDto {
  @IsString() @MaxLength(6) codigoNacional!: string;
  @IsOptional() @IsString() @MaxLength(20) codigoMunicipal?: string;
  @IsString() @MaxLength(2000) descricao!: string;
  @IsString() @MaxLength(18) valor!: string;
  @IsOptional() @IsString() @MaxLength(9) nbs?: string;
}

// Forma do corpo. Valores (CNPJ, datas, faixas) ficam com a validacao de dominio: DPS_INVALIDA.
export class EmitirNfseDto {
  @IsString() @Length(1, 64) clienteId!: string;
  @IsIn(['MEI', 'SN']) simples!: 'MEI' | 'SN';
  @IsOptional() @IsString() @Length(1, 15) inscricaoMunicipal?: string;
  @IsOptional()
  @ValidateNested()
  @Type(() => TomadorDto)
  tomador?: TomadorDto;
  @IsDefined()
  @ValidateNested()
  @Type(() => ServicoDto)
  servico!: ServicoDto;
  @IsString() @MaxLength(10) competencia!: string;
}

// Forma basica no DTO (mesmos limites do dominio); o dominio revalida e e a autoridade final.
export class CancelarNfseDto {
  @IsIn(['1', '2', '9']) motivoCodigo!: string;
  @IsString() @Length(15, 255) justificativa!: string;
}

// Limite fora de 1..100 e erro 400: nunca corta em silencio.
export class ListarEmissoesQuery {
  @IsOptional() @IsString() @Length(1, 64) clienteId?: string;
  @IsOptional() @IsString() @Length(1, 500) cursor?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(LIMITE_MAXIMO)
  limite: number = LIMITE_PADRAO;
}
