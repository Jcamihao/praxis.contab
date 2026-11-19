import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

// 5 tentativas por minuto por IP + e-mail. Chave pelo corpo cru (o ValidationPipe roda depois).
@Injectable()
export class LimiteLoginGuard extends ThrottlerGuard {
  protected getTracker(req: Record<string, any>): Promise<string> {
    const bruto: unknown = (req.body as { email?: unknown } | undefined)?.email;
    const email = typeof bruto === 'string' ? bruto.trim().toLowerCase() : '';
    return Promise.resolve(`${String(req.ip)}|${email}`);
  }
}
