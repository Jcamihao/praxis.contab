// Rotacao da chave mestra do cofre de certificados. Comando administrativo: nunca por rota.
// Uso (ver docs/HANDOFF.md): EMISSAO_CHAVE_MESTRA=<atual> EMISSAO_CHAVE_MESTRA_NOVA=<nova>
//   DATABASE_URL_ADMIN=<role com BYPASSRLS> npx ts-node -r tsconfig-paths/register scripts/rotacionar-chave-mestra.ts --confirmar
// Sem --confirmar so mostra os identificadores (impressao curta, nao a chave) e nao toca no banco.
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
  const de = new ChaveMestraEnv(variavel('EMISSAO_CHAVE_MESTRA'));
  const para = new ChaveMestraEnv(variavel('EMISSAO_CHAVE_MESTRA_NOVA'));
  if (de.idChave === para.idChave) {
    console.error('Chave atual e chave nova sao iguais. Nada a fazer.');
    process.exitCode = 1;
    return;
  }
  console.log(`Chave atual: ${de.idChave}. Chave nova: ${para.idChave}.`);
  if (!process.argv.includes('--confirmar')) {
    console.log(
      'Nada alterado. Confira os identificadores e rode com --confirmar.',
    );
    return;
  }
  const admin = new PrismaClient({
    datasourceUrl: variavel('DATABASE_URL_ADMIN'),
  });
  try {
    const rotacao = new RotacionarChaveMestra(
      new RepositorioRotacaoPrisma(admin),
    );
    const resultado = await rotacao.executar({ de, para });
    console.log(`Certificados recifrados: ${resultado.recifrados}`);
  } finally {
    await admin.$disconnect();
  }
}

main().catch((erro: unknown) => {
  console.error(
    `Falha na rotacao: ${erro instanceof Error ? erro.name : 'erro desconhecido'}`,
  );
  process.exitCode = 1;
});
