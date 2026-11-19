import { Controller, Get } from '@nestjs/common';
import { Publico } from '../auth';

@Controller()
export class SaudeController {
  @Publico()
  @Get('saude')
  consultar(): { status: string } {
    return { status: 'ok' };
  }
}
