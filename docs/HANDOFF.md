# HANDOFF: praxis.contab (app)

Passagem de bastão. Quem continua o trabalho lê este arquivo primeiro. Quando o estado mudar de forma relevante, atualizar aqui e commitar junto.

## 1. Projeto

- **O que é:** sistema de conferência de notas fiscais para escritórios de contabilidade. O contador envia XMLs de notas de saída (NF-e e NFS-e padrão nacional). O sistema recalcula os impostos chamando duas calculadoras da Receita Federal (RTC) e aponta divergências entre o valor informado e o calculado.
- **Para quem:** escritórios de contabilidade (contador e equipe). Multi-tenant por `escritorioId`.
- **Objetivo desta fase:** núcleo de conferência funcionando de ponta a ponta (login, clientes, envio de XML, cálculo, resultado, exportação CSV).
- **Princípio que mais pesa:** o resultado é **simulado, apoio ao contador**. Nunca apresentar como cálculo oficial. Erro de calculadora nunca vira divergência. Dado de um escritório nunca aparece para outro.

## 2. Repositório

- **Caminho local:** `/home/caminhao/coding/praxis./praxis.contab/app`
- **Remoto:** sem remoto. Push não feito (nem possível ainda).
- **Convenção de commit:** prosa em português, primeira linha no formato `tipo: descrição` (`chore:`, `docs:`, `feat:`, `fix:`). Commit termina com a linha `Co-Authored-By` do harness.
- **Estado do git:** árvore com os commits da Tarefa 2 na branch `feat/schema-rls` (ver `git log`). Não mergeada em `develop` ainda. Ver "Onde parou".

### Branch de trabalho

- **Branch atual:** `feat/schema-rls`
- **Tipo:** feat
- **Base:** `develop`
- **No remoto:** não (sem remoto configurado)
- **Confirmação no início da sessão:** `git branch --show-current` deve dar `feat/schema-rls`. Se divergir, avisar antes de qualquer commit.

### Últimos commits relevantes

- `46a6ce1` merge: esqueleto do back, contrato da API e handoff (base da Tarefa 2, em `develop`)
- `d43f9bd` docs: alinha codigos de erro do contrato ao plano
- `b02484e` chore: esqueleto do backend
- `2a2eb07` chore: postgres local e roles
- `2b2c3b7` merge: dockerfiles das calculadoras (Tarefa 0, infra das calculadoras)

## 3. Stack

- **Node** 20.20.2, **npm** 10.8.2 (instalados na máquina de dev)
- **Backend:** NestJS 11 (`@nestjs/core` 11.2.11), TypeScript 5.9.3, Jest 30.5.2 com ts-jest 29.4.15, ESLint 9.39.5 com typescript-eslint e Prettier. Faixas de versão copiadas do `praxis.psi/backend/package.json`.
- **Banco:** PostgreSQL 16 (imagem `postgres:16-alpine`) em container, porta `127.0.0.1:5437`.
- **ORM:** Prisma 6.19.3 (`@prisma/client` e `prisma`, mesma faixa do `praxis.psi`). Schema em `backend/prisma/schema.prisma`; migration base em `backend/prisma/migrations/20261118120000_base/`.
- **Calculadoras RTC** (serviços externos, rodam em containers a partir de `app/infra/`):
  - regime regular, versão 1.6.1, `http://127.0.0.1:8080/api`
  - simples nacional, versão 0.0.6, `http://127.0.0.1:8082/api`
- **Repositórios de referência (somente leitura):** `praxis.contab/repos/` (clones das calculadoras) e `praxis.psi/` (padrão de auth, RLS e roles; não copiar código de domínio).

## 4. Como rodar

### Banco

Na raiz de `app/`:

```
docker compose up -d
```

- Os roles e o banco são criados no **primeiro start** do volume (`docker/initdb/01-roles.sql`). Para recriar, `docker compose down` e apagar o volume `app_praxis_contab_pgdata` (só este volume, nunca `docker system prune`).
- Armadilha no WSL: exportar `DOCKER_CONFIG` apontando para um diretório com config vazia, senão dá erro de `credsStore`.

### Backend

Em `app/backend/`:

```
cp .env.example .env     # o .env é gitignored
npm install
npm run start:dev
```

- Variáveis (só os nomes; valores no `.env.example` são de dev): `DATABASE_URL` (praxis_app, runtime, sujeito a RLS), `DATABASE_URL_OWNER` (praxis_owner, só migrations e preparo de teste), `PORT`, `RTC_REGIME_REGULAR_URL`, `RTC_SIMPLES_NACIONAL_URL`, `JWT_SECRET` (mínimo 32 caracteres).
- Migrations: `npm run db:migrate` (usa `DATABASE_URL_OWNER` via `directUrl`). Cliente Prisma: `npm run db:generate`.
- Testes de RLS (`src/prisma/rls.spec.ts`): exigem o banco do compose no ar e migrado. Sem banco ou sem as variáveis, FALHAM (nada de skip). Passo a passo no `app/README.md`, seção "Testes de RLS".
- Se faltar ou for inválida, a subida para com mensagem listando **só os nomes** das variáveis com problema.
- Subida na porta `PORT`, ligada em `127.0.0.1`.

### Comandos e verde atual

Medidos em `app/backend` na Tarefa 2 (branch `feat/schema-rls`), com `.env` carregado (`set -a; . ./.env; set +a`):

- `npm run build`: verde.
- `npm run lint`: verde.
- `npm test`: verde, 3 suítes e 46 testes (`rls.spec.ts` com 39, `env.spec.ts` e `saude/saude.spec.ts` com 7). Saída sem warning.
- Smoke da Tarefa 1 (`GET /saude` com `node dist/main.js`): verificado naquela tarefa, não repetido na Tarefa 2.
- Banco: `praxis_app` e `praxis_owner` conectam; `praxis_app` com `rolbypassrls = f` e `rolsuper = f` (conferido pelo próprio teste de RLS).

Armadilhas:
- `pkill -f` pode matar o próprio shell que o chamou. Usar PID guardado.

## 5. Planos

- **Fonte única da ordem de trabalho:** `docs/superpowers/plans/2026-11-18-praxis-contab-nucleo-conferencia.md`, na pasta pai `praxis.contab/` (fora de `app/`). Ler as tarefas na ordem; a Tarefa 1 é esta.
- **Spec:** `docs/superpowers/specs/2026-11-18-praxis-contab-nucleo-conferencia-design.md` (pasta pai).
- **Contrato da API:** `docs/contrato-api.md` (aqui em `app/`). É lido pelo front (mock) e pelo back. Mudança de contrato começa no arquivo.
- **Decisões do dono já tomadas** (registradas no ledger e no brief):
  - Tipos aceitos: NF-e e NFS-e padrão nacional, **só notas de saída** (cliente = emitente).
  - Limites: até 200 arquivos por envio, 5 MB por arquivo.
  - Regime `1` → simples nacional; regime `3` → regime regular; regime `2` → documento `pendente` (ainda em aberto).
  - Erro de item (`REG-`, `VSN-`) marca só o item como `erro`. Calculadora fora do ar: 2 tentativas com espera, depois `falha_temporaria`, nunca divergência.
  - Isolamento por `escritorioId` com RLS (`ENABLE` + `FORCE`), roles sem `BYPASSRLS`, contexto por `set_config(..., true)` dentro de transação.
  - Login por e-mail e senha, bcrypt, cookie httpOnly, CSRF como no psi. Sem 2FA.
  - Valores monetários: string decimal ou `Decimal`, nunca `float`.
  - Aviso fixo em toda tela de resultado: "cálculo simulado, apoio ao contador".
  - Cada módulo é dono dos seus dados, sem FK nem join entre módulos; fala por interface pública (`index.ts`).
- **Módulos previstos:** `integracao-rtc`, `conferencia` (ainda não existem; esta tarefa só montou o esqueleto).

## 6. Onde parou

- **Tarefas 0 e 1 em `develop`:** infra das calculadoras (merge `2b2c3b7`), compose e roles do Postgres, esqueleto do backend com `env.ts` e `GET /saude`, contrato da API.
- **Feito na Tarefa 2 (branch `feat/schema-rls`, não mergeada em `develop`):**
  - Schema Prisma (7 tabelas: Escritorio, Usuario, ModuloContratado, Cliente, Conferencia, Documento, ConferenciaItem) e migration base com CHECKs, GRANTs mínimos (sem DELETE para `praxis_app`) e RLS `ENABLE` + `FORCE` com policy `escritorio_proprio` em todas. Usuario tem também `usuario_login` (SELECT por e-mail, para o login).
  - `PrismaService` (conexão como praxis_app) e `TenantPrismaService` com `comEscritorio` e `comLogin`. São os únicos lugares com `set_config`, sempre `LOCAL` dentro de transação.
  - `rls.spec.ts` (39 testes após a revisão) escrito antes da implementação (RED: módulo ausente; depois GREEN).
  - Mutantes rodados e restaurados (evidência no relatório da tarefa).
- **Decisões de schema tomadas nesta tarefa (não estavam no brief literal):**
  - FK composta `(conferenciaId, escritorioId)` de Documento para Conferencia, e de ConferenciaItem para Conferencia e Documento, com `UNIQUE(id, escritorioId)` no pai. Garante que filho e pai são do mesmo escritorio, o que a RLS sozinha não garante (a checagem de FK ignora RLS).
  - FK simples de cada `escritorioId` para `Escritorio(id)`. Escritorio é a raiz do tenant, não outro módulo.
  - CHECKs extras: `Usuario.email` minúsculo, `Cliente.uf` com 2 caracteres, `Cliente.cnpj` e `Documento.emitenteCnpj` com 14 dígitos, `Cliente.municipio` com 7 dígitos.
- **Verificado:** build, lint e 46 testes verdes; os três mutantes do brief com evidência; `prisma migrate deploy` aplicado como `praxis_owner`.
- **Presumido / não verificado:**
  - Não há auth, login nem endpoint de negócio ainda. `comLogin` existe e está testado, mas nenhuma rota o usa.
  - A migration base foi aplicada só no banco de dev local. Não há migration de produção nem teste em outro Postgres.
  - Não foi testado o `docker compose up` de `infra/` (calculadoras) nesta tarefa.
- **Estado do ambiente:** container `app-postgres-1` parado (`docker compose down`), volume `app_praxis_contab_pgdata` mantido (banco de dev). Nenhum servidor do backend rodando.

## 7. O que falta

Ordem vem do plano. Próximos passos previstos:

1. Tarefa 2 em diante do plano (ler `docs/superpowers/plans/...`). Antes da Tarefa 3, a Tarefa 2 precisa ser mergeada em `develop` (merge `--no-ff`, branch apagada), o que é feito sem pedir aprovação porque `develop` não é produção.
2. Antes de implementar `conferencia`: fechar as pendências do contrato (seção "Pendências do contrato" de `docs/contrato-api.md`).
3. Dependências externas:
   - decisão do dono sobre o banco do Simples Nacional (ver seção 8).
   - decisão do dono sobre regime `2`.

## 8. Desafios e riscos

- **Calculadora do simples nacional sem o banco oficial.** O banco é gerado por Flyway no build (mesmo processo do CI do repo), não a cópia oficial do bucket OBS. A variável `DB_DOWNLOAD_URL` não tem valor documentado. Risco: resultados podem divergir do oficial.
- **Regime regular só tem vigência 2026.** Para datas de 2027 a calculadora responde 404 (`aliquota-nao-encontrada`). É falta de dado, não bug do app. O app precisa tratar 404 de negócio sem virar divergência.
- **Portas:** o `application-offline.yml` do simples diz porta 3000, mas a real é 8082 (`application.yml`). Usar 8082.
- **WSL e Docker:** erro de `credsStore` sem `DOCKER_CONFIG` limpo (ver seção 4).
- **Calculadora pode cair:** tratar como `falha_temporaria` (2 tentativas, depois estado final), nunca como divergência.
- **Validação só de presença/formato de env.** Não testa conexão com o banco nem com as calculadoras na subida.

## 9. Decisões abertas do dono

Não decidir sozinho. Perguntar:

1. Banco do Simples Nacional: aceitar o banco gerado por Flyway (processo do CI do repo) ou obter a URL/cópia oficial do bucket OBS?
2. Regime `2`: o que fazer com o documento (hoje `pendente`, sem regra)?
3. Quando exatamente o estado `simulado` do item acontece?
4. Vigência 2027: aguardar nova versão da calculadora ou aceitar 404 como "sem cálculo"?
5. Confirmar a Tarefa 0 em `develop` (ver seção 6).

## 10. Regras do dono e convenções

### Regras de git

- `master` = produção. Só recebe merge quando o dono pedir explicitamente.
- `develop` = testes gerais antes da produção. Nunca commit direto de feature ou correção; só merge de branch de trabalho.
- Toda tarefa nova abre branch a partir de `develop` atualizada: `feat/<nome-curto>` para funcionalidade, `fix/<nome-curto>` para bug.
- Ao terminar a feature ou o fix (testes, lint e build verdes, conferência feita): `git merge --no-ff` em `develop`, testes de novo na `develop`, push da `develop` (quando houver remoto) e apagar a branch de trabalho (local e remota).
- Merge de `develop` em `master`: só com pedido explícito do dono. Nunca por conta própria.
- Repositório novo: branch principal é `master` (nunca `main`) e cria-se também a `develop`.
- Nunca `git push --force` sem pedido. Push rejeitado: `git pull` (merge), testes, push de novo. Conflito não trivial: parar e avisar.
- Antes de push: `git status` e `git diff --stat`. Nada de `.env`, chave, segredo, log de subagente ou arquivo gerado.
- Projeto sem remoto: fazer o commit e dizer "sem remoto, push não feito". Não criar remoto sozinho.
- Teste, lint ou build vermelho: não commitar nem dar push.

### O que nunca fazer

- Push, deploy ou ação em servidor sem pedido explícito.
- Colocar segredo, chave, senha ou dado pessoal no chat, no HANDOFF ou em commit.
- Logar XML ou CNPJ. Log só com id interno.
- `docker system prune` ou mexer em containers que não são deste projeto.
- Commitar `node_modules`, `dist`, `.env`.

### Padrões de código e de teste

- TDD: teste que falha primeiro, depois a implementação, com RED e GREEN registrados.
- Backend: NestJS 11, Prettier com aspas simples e vírgula final, ESLint com type-check.
- Valores monetários: string decimal ou `Decimal`, nunca `float`.
- Isolamento: `escritorioId` vem da sessão, nunca do corpo. RLS com `ENABLE` + `FORCE`.
- Módulo não faz join nem FK com outro módulo. Fala pela interface pública (`index.ts`).

### Subagentes

- Quem desenvolve código e testes: modelo haiku.
- Quem revisa e corrige: modelo sonnet. Obrigatório em item de segurança (RLS, criptografia, auth, sessão, dado clínico).
- Um subagente por vez. Brief e contrato completos em cada um.
- O agente principal confere o diff, roda build, lint e testes antes de dar como pronto.

### Comunicação

- Respostas diretas, em passos curtos. Recomendar uma opção e dizer o porquê.
- Pendências vão para a lista do próximo passo, não espalhadas no texto.

## 11. Onde estão os detalhes

- Contrato da API: `app/docs/contrato-api.md`
- Plano: `praxis.contab/docs/superpowers/plans/2026-11-18-praxis-contab-nucleo-conferencia.md`
- Spec: `praxis.contab/docs/superpowers/specs/2026-11-18-praxis-contab-nucleo-conferencia-design.md`
- Ledger de execução (gitignored): `app/.superpowers/sdd/2026-11-18-praxis-contab-nucleo-conferencia/progress.md`
- Relatórios das tarefas: `app/.superpowers/sdd/2026-11-18-praxis-contab-nucleo-conferencia/task-N-report.md`
- Calculadoras (como subir, portas, achados do spike): `app/infra/SPIKE.md`
- Padrões de referência: `praxis.psi/backend/src/auth/` (auth, CSRF, cookies) e `praxis.psi/docker/initdb/01-roles.sql`
