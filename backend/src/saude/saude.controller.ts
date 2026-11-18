import { Controller, Get } from '@nestjs/common';

@Controller()
export class SaudeController {
  @Get('saude')
  consultar(): { status: string } {
    return { status: 'ok' };
  }
}
