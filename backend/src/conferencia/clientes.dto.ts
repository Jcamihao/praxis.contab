import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

export class CriarClienteDto {
  @Matches(/^\d{14}$/) cnpj!: string;
  @IsString() @Length(1, 200) nome!: string;
  @IsInt() @IsIn([1, 2, 3]) crt!: number;
  @Matches(/^[A-Z]{2}$/) uf!: string;
  @IsInt() @Min(11) @Max(53) codigoUf!: number;
  @IsInt() @Min(1000000) @Max(9999999) municipio!: number;
  @IsOptional() @IsString() @Length(1, 10) cAtivSN?: string;
  @IsOptional() @Matches(/^\d{1,5}(\.\d{1,4})?$/) pIBSSN?: string;
  @IsOptional() @Matches(/^\d{1,5}(\.\d{1,4})?$/) pCBSSN?: string;
}

export function cnpjValido(cnpj: string): boolean {
  if (!/^\d{14}$/.test(cnpj) || /^(\d)\1+$/.test(cnpj)) return false;
  const digito = (pesos: number[]) => {
    const resto =
      pesos.reduce((total, peso, i) => total + Number(cnpj[i]) * peso, 0) % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  return (
    digito([5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(cnpj[12]) &&
    digito([6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(cnpj[13])
  );
}
