// Rotacao da chave mestra do cofre de certificados. Comando administrativo: nunca por rota.
// Uso (ver docs/HANDOFF.md): EMISSAO_CHAVE_MESTRA=<atual> EMISSAO_CHAVE_MESTRA_NOVA=<nova>
//   DATABASE_URL_ADMIN=<role com BYPASSRLS> npx ts-node -r tsconfig-paths/register scripts/rotacionar-chave-mestra.ts
// Nunca imprime as chaves: erro mostra so o nome da classe.
import { PrismaClient } from '@prisma/client';
import { RotacionarChaveMestra } from '../src/emissao/aplicacao/rotacionar-chave-mestra';
import { ChaveMestraEnv } from '../src/emissao/infra/chaves/chave-mestra-env';
import { RepositorioRotacaoPrisma } from '../src/emissao/infra/persistencia/repositorio-rotacao-prisma';

function variavel(nome: string): string {
  const valor = process.env[nome];
  if (valor === undefined || valor === '') {
    throw new Error(`${nome} ausente`);
  }
  return valor;
}

async function main(): Promise<void> {
  const admin = new PrismaClient({ datasourceUrl: variavel('DATABASE_URL_ADMIN') });
  try {
    const rotacao = new RotacionarChaveMestra(new RepositorioRotacaoPrisma(admin));
    const resultado = await rotacao.executar({
      de: new ChaveMestraEnv(variavel('EMISSAO_CHAVE_MESTRA')),
      para: new ChaveMestraEnv(variavel('EMISSAO_CHAVE_MESTRA_NOVA')),
    });
    console.log(`Certificados recifrados: ${resultado.recifrados}`);
  } finally {
    await admin.$disconnect();
  }
}

main().catch((erro: unknown) => {
  console.error(`Falha na rotacao: ${erro instanceof Error ? erro.name : 'erro desconhecido'}`);
  process.exitCode = 1;
});
