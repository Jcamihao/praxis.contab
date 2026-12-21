# praxis.contab (app)

Sistema para escritórios de contabilidade. Versão atual: **0.2.0** (ver `CHANGELOG.md`).

- **Conferência** (módulo `conferencia`): confere notas fiscais de saída (NF-e e NFS-e padrão nacional) com as calculadoras RTC da Receita. Resultado simulado, apoio ao contador.
- **Emissão de NFS-e** (módulo `emissao`, em construção): emite NFS-e padrão nacional para clientes Simples Nacional (incluindo MEI). Prontos no back: cofre de certificados A1, montagem, validação e assinatura da DPS, cliente da Sefin com mTLS, pedidos com idempotência e worker, e as rotas `POST /emissoes`, `GET /emissoes` e `GET /emissoes/:id`. Faltam baixar XML e PDF, cancelamento e cálculo pré-emissão. O fio com a Sefin (campos e códigos) ainda não foi verificado contra a Receita real; só a produção restrita está prevista. Ver `docs/HANDOFF.md`.

O front (Angular) será feito à parte, a partir de `docs/PROMPT-TELAS.md`.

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

## Variáveis de ambiente do módulo `emissao`

Todas opcionais; sem elas o resto da API sobe e só o uso do recurso falha, citando o nome da variável (nunca o valor). Ver `backend/.env.example`.

| Variável | Para quê |
|---|---|
| `EMISSAO_CHAVE_MESTRA` | base64 de 32 bytes; cifra os certificados A1 guardados |
| `EMISSAO_SEFIN_URL` | endereço https da API da Sefin nacional |
| `EMISSAO_SEFIN_CA` | caminho de um arquivo PEM com as ACs da Sefin (cadeia ICP-Brasil) |
| `EMISSAO_AMBIENTE` | `PRODUCAO_RESTRITA` (padrão) ou `PRODUCAO` |
| `EMISSAO_WORKER_INTERVALO_MS` | liga o worker de emissão (1 a 3600000 ms); desligado por padrão |

Os XSD oficiais da Sefin ficam em `backend/vendor/xsd-sefin/` e precisam ir junto do `dist` no deploy.

## Comandos

Em `app/backend/`: `npm run build`, `npm run lint`, `npm test` (os testes de RLS exigem o banco, ver acima).

## Documentação

- Contrato da API: `docs/contrato-api.md`
- Prompt das telas (entrada do front): `docs/PROMPT-TELAS.md`
- Plano e spec da emissão: `docs/superpowers/plans/2026-12-09-praxis-contab-emissao.md` e `docs/superpowers/specs/2026-12-09-praxis-contab-emissao-design.md`
- Pesquisa da Sefin (verificado e não verificado): `docs/pesquisa-sefin-nfse.md`
- Handoff (estado atual, decisões, pendências): `docs/HANDOFF.md`

## Testes com banco do módulo `emissao`

Os specs de RLS, repositório, fluxo e controller usam Postgres real. Suba um Postgres descartável numa porta livre (`ss -ltn`), aplique `npm run db:migrate` com `DATABASE_URL_OWNER` e exporte `DATABASE_URL`, `DATABASE_URL_OWNER`, `DATABASE_URL_ADMIN`, `JWT_SECRET`, `EMISSAO_CHAVE_MESTRA` e `PORT`. Rode um arquivo por vez (`npx jest --runInBand <arquivo>`).

## Testes de contrato da RTC

`npm run test:contrato` (em `backend/`) roda o teste `@contrato` contra as calculadoras reais. Não entra no `npm test`. Subir antes os containers a partir de `app/`: `docker compose -f infra/docker-compose.calc.yml up -d --no-build`. Sem os containers, o teste falha.

