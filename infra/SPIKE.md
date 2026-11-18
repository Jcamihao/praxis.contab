# Spike: Dockerfiles das calculadoras RTC

Tarefa 0 do núcleo de conferência. Objetivo: provar que as duas calculadoras da Receita (Java 21, Spring Boot) sobem em container, com versão fixada, antes de o praxis.contab depender delas.

## Resultado

| Serviço | Versão | Porta | Status | Verificação |
|---|---|---|---|---|
| calc-regime-regular | 1.6.1 | 8080 (contexto `/api`) | Subiu | Endpoint responde 200 com data de 2026. Com a data pedida (2027-03-10) responde 404 de negócio (ver "Achados") |
| calc-simples-nacional | 0.0.6 | 8082 (contexto `/api`) | Subiu, **com ressalva sobre o banco** | `/api/versao` responde 200 |

## Achados (leia antes de seguir)

1. **Simples Nacional: a URL do banco não foi encontrada.** `DB_DOWNLOAD_URL` é a variável que o código lê, mas o repositório não documenta valor algum (buscado em README, ADRs, CHANGELOG-ausente, yml, workflows, histórico git de 5 commits). Não inventei URL.
2. **Alternativa usada no spike:** o próprio CI do repo simples (`.github/workflows/publish-jacoco-report.yml`, passos 2b e 3) gera o banco com Flyway a partir dos scripts do repo regime-regular. O Dockerfile faz o mesmo, com o clone de regime-regular como contexto nomeado `flyway-src`. Resultado: banco `calculadora-pro.db` gerado no build, `versaoDb` V0059. **Essa não é a cópia oficial do bucket OBS.** Decisão para o dono: aceitar esse banco gerado (mesmo processo do CI do repo) ou obter a URL/cópia oficial do bucket.
3. **Regime regular: dados só até 2026.** O banco gerado tem `ALIQUOTA_REFERENCIA` só com vigência 2026-01-01 a 2026-12-31. O curl do brief (data 2027-03-10) devolve 404 `aliquota-nao-encontrada`. O app está saudável; é falta de dado para 2027. Com data 2026-06-01 responde 200 `{"aliquotaReferencia":0.9}`.
4. **Portas:** o `application-offline.yml` do simples diz "porta 3000", comentário antigo. A porta real é 8082 (`application.yml`). Confirmado pelo log do container.
5. **Credencial do Docker:** `~/.docker/config.json` usa `credsStore: desktop.exe`, que falha no WSL ("Invalid argument"). Pulls e builds funcionaram com `DOCKER_CONFIG` apontando para um config vazio (`{}`) fora do repo. Não altera nada da máquina.

## Variáveis de ambiente

Nenhuma é obrigatória para subir.

| Nome | Serviço | Uso |
|---|---|---|
| `JAVA_OPTS` | ambos | Opções extras da JVM (vazio por padrão) |
| `DB_DOWNLOAD_URL` | simples | Base do bucket OBS. Não usada: o arquivo já existe no build, então o download é pulado. Vazia (valor não definido) |
| `API_SIMPLES_DB_FILENAME` | simples | Nome do arquivo do banco. Padrão `calculadora-pro.db` |

Nenhum segredo nos Dockerfiles ou no compose.

## Build

Contextos: os clones read-only em `repos/`. Nada é copiado para fora nem editado.

```
docker build -t praxis-calc-regime-regular:1.6.1 \
  -f app/infra/calc-regime-regular/Dockerfile \
  repos/calculadora-rtc-regime-regular

docker build --build-context flyway-src=repos/calculadora-rtc-regime-regular \
  -t praxis-calc-simples-nacional:0.0.6 \
  -f app/infra/calc-simples-nacional/Dockerfile \
  repos/calculadora-rtc-simples-nacional
```

Ou: `docker compose -f app/infra/docker-compose.calc.yml up -d --build` (a validação de sintaxe com `docker compose config` passou).

### Tempos (primeira execução, imagens base já baixadas)

| Imagem | Tempo total | Passo mais longo |
|---|---|---|
| regime-regular 1.6.1 | ~57 s | Maven + Flyway (~52 s) |
| simples-nacional 0.0.6 | ~46 s | Maven + Flyway (~41 s) |

### Tamanhos

| Imagem | Tamanho |
|---|---|
| praxis-calc-regime-regular:1.6.1 | 648 MB (banco de 5,3 MB) |
| praxis-calc-simples-nacional:0.0.6 | 636 MB (banco de 5,3 MB) |

Base: `eclipse-temurin:21-jre` (runtime) e `eclipse-temurin:21-jdk` (build, descartada no multi-stage).

## Como cada um sobe

- Regime regular: `java -Dspring.profiles.active=offline -jar /app/api-regime-geral.jar` em `/app`, onde está `./calculadora/db`. Boot em ~8,5 s.
- Simples: mesmo modelo, em `/app`. Boot em ~7 s. Log: "Banco de dados já presente ... download da OBS dispensado."

## Verificação

- Regime: `curl -s localhost:8080/api/calculadora/dados-abertos/aliquota-uniao?data=2027-03-10` gerou 404 (dado inexistente para 2027). Com `data=2026-06-01`, 200.
- Simples: `curl -s localhost:8082/api/versao` retornou 200 com `{"versaoApp":"0.0.6","versaoDb":"V0059","descricaoVersaoDb":"Habilitação de 820 para NFSe.","dataVersaoDb":"2026-09-30","ambiente":"offline"}`.

Os containers de teste foram parados e removidos. As imagens ficaram no Docker local.

## Não verificado

- Testes unitários e de integração dos repos (não há suíte exigida neste spike; `-DskipTests` no build).
- Rede `praxis-contab` com os dois serviços se falando (só o publish em 127.0.0.1 foi testado).
- Equivalência do banco gerado pelo Flyway com o banco oficial do bucket.
- Subir pelo compose (só `docker compose config`, sintaxe OK).

## Próximo passo

Dono decide a origem do banco do simples (item 2). Até lá, a Tarefa 4 não segue.
