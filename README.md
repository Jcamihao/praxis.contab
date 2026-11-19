# praxis.contab (app)

Conferência de notas fiscais de saída (NF-e e NFS-e padrão nacional) com as calculadoras RTC da Receita. Resultado simulado, apoio ao contador.

## Como subir

1. Banco (raiz de `app/`):

   ```
   docker compose up -d
   ```

   Postgres 16 em `127.0.0.1:5437`. Senhas de dev são públicas (ver `docker/initdb/01-roles.sql`).

2. Backend (`app/backend/`):

   ```
   cp .env.example .env
   npm install
   npm run start:dev
   ```

   Teste rápido: `curl http://127.0.0.1:3000/saude` deve responder `{"status":"ok"}`.

## Banco e migrations

Em `app/backend/`, com o banco no ar e o `.env` preenchido (`DATABASE_URL` = praxis_app, `DATABASE_URL_OWNER` = praxis_owner):

```
npm run db:migrate    # aplica as migrations como praxis_owner
npm run db:generate   # regera o cliente Prisma
```

## Testes de RLS

`src/prisma/rls.spec.ts` roda contra o Postgres do compose, já migrado. Se o banco não responder ou faltar variável, o teste FALHA (não pula). Passo a passo:

```
cd app && docker compose up -d
cd backend && set -a && . ./.env && set +a
npm run db:migrate
npm test
```

Ao terminar: `docker compose down` (o volume `app_praxis_contab_pgdata` fica; não usar `docker system prune`). No WSL, se der erro de `credsStore`, exportar `DOCKER_CONFIG` para um diretório com config vazia (ver `docs/HANDOFF.md`, seção 4).

## Comandos

Em `app/backend/`: `npm run build`, `npm run lint`, `npm test` (os testes de RLS exigem o banco, ver acima).

## Documentação

- Contrato da API: `docs/contrato-api.md`
- Handoff (estado atual, decisões, pendências): `docs/HANDOFF.md`

## Testes de contrato da RTC

`npm run test:contrato` (em `backend/`) roda o teste `@contrato` contra as calculadoras reais. Não entra no `npm test`. Subir antes os containers a partir de `app/`: `docker compose -f infra/docker-compose.calc.yml up -d --no-build`. Sem os containers, o teste falha.

