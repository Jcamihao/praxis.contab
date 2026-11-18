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

## Comandos

Em `app/backend/`: `npm run build`, `npm run lint`, `npm test`.

## Documentação

- Contrato da API: `docs/contrato-api.md`
- Handoff (estado atual, decisões, pendências): `docs/HANDOFF.md`
