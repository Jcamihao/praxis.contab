import { HttpException } from '@nestjs/common';

// Erro no formato do contrato: { codigo, mensagem }. `codigo` e o contrato (UPPER_SNAKE), `mensagem` e para o usuario.
export class ErroApi extends HttpException {
  constructor(status: number, codigo: string, mensagem: string) {
    super({ codigo, mensagem }, status);
  }
}
