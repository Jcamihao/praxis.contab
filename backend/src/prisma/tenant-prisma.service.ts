// UNICOS lugares do codigo com set_config: 'app.current_escritorio_id' (comEscritorio) e
// 'app.modo_worker' (comModoWorker). Contexto = transacao interativa com set_config LOCAL
// (is_local = true): some no COMMIT/ROLLBACK e nao vaza para a proxima requisicao do pool.
// Dentro de `fn`: so banco via `tx`. Sem I/O de rede (segura a conexao e estoura o timeout)
// e sem `comEscritorio`/`comLogin` aninhado (abriria outra transacao, sem o contexto).
import { Inject, Injectable } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaService } from './prisma.service';

type Fn<T> = (tx: Prisma.TransactionClient) => Promise<T>;

const OPCOES_TX = { timeout: 5000, maxWait: 2000 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class TenantPrismaService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaClient) {}

  // Executa `fn` com o escritorio do contexto. Valida antes de tocar o banco; a mensagem nao ecoa o valor.
  comEscritorio<T>(escritorioId: string, fn: Fn<T>): Promise<T> {
    if (!UUID.test(escritorioId)) {
      return Promise.reject(new Error('escritorioId invalido'));
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.current_escritorio_id', ${escritorioId}, true)`;
      return fn(tx);
    }, OPCOES_TX);
  }

  // Modo worker: so SELECT em EmissaoPedido de todos os escritorios (policy modo_worker_leitura).
  // Usar so para descobrir trabalho; qualquer escrita volta por comEscritorio.
  comModoWorker<T>(fn: Fn<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.modo_worker', 'on', true)`;
      return fn(tx);
    }, OPCOES_TX);
  }

  // So para o login: abre a policy usuario_login (SELECT em Usuario pelo e-mail).
  // O e-mail ja chega normalizado (trim + lowercase) de quem chama.
  comLogin<T>(email: string, fn: Fn<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.login_email', ${email}, true)`;
      return fn(tx);
    }, OPCOES_TX);
  }
}
