# HANDOFF — praxis.contab (pesquisa dos repos da Receita Federal)

Estado em 2026-11-18.

## Projeto

`praxis.contab` é a ideia de produto da Praxis para contabilidade. O dono ainda NÃO definiu o trabalho único nem o usuário. Esta pasta, por enquanto, guarda só a pesquisa técnica: três repositórios públicos da Receita Federal (organização GitHub `ReceitaFederal`) clonados e transformados em grafo de conhecimento com o graphify. Nenhum código da Praxis existe aqui. Os repos são terceiros (licença MIT, Receita Federal do Brasil, 2026); não são nossos.

## Repositório

- Pasta local: `/home/caminhao/coding/praxis./praxis.contab/` (a pasta pai `praxis.` não é repositório git).
- Os clones ficam em `repos/` (cada um com seu `.git`, clonados com `--depth 50`). Remoto de cada clone: `https://github.com/ReceitaFederal/<nome>.git`. Não alterar esses clones.
- Desde 2026-11-30 a raiz `praxis.contab/` é o repositório git do app (antes era `praxis.contab/app/`, que foi achatado para cá; `backend/` fica na raiz). Sem remoto, push não feito. `repos/`, `graphify-out/` e `.claude/` ficam fora do git (`.git/info/exclude`).
- **Branch de trabalho:** `develop` guarda o trabalho da conferência de XML; `master` só tem o commit inicial. Branch base de novas tarefas: `develop`.
- **Regras de git:** `master` = produção, `develop` = testes; nunca commit direto de feature em nenhuma das duas. Demanda nova abre `feat/<nome>` (ou `fix/<nome>`) a partir de `develop`; ao terminar, merge `--no-ff` em `develop` e a branch de trabalho é apagada; merge em `master` só a pedido explícito do dono. Repo novo nasce com `master` + `develop`. Em `Leke/` a principal é `main`, sem `develop`.

## O que são os 3 repos (verificado lendo README e ADRs)

Os três compõem a "Calculadora RTC" da Reforma Tributária do Consumo (LC 214/2025): CBS, IBS e Imposto Seletivo.

1. **calculadora-rtc-regime-regular** (Java 21, Spring Boot 3.5.16, SQLite somente leitura, Flyway, Caffeine, Springdoc; versão 1.6.1). API REST do regime geral. Calcula CBS/IBS/IS, gera e valida XML dos grupos de tributação (NF-e, NFC-e, NFS-e etc.) contra XSD, e expõe dados abertos (CST, cClassTrib, NCM, NBS, alíquotas de União, UF e município, fundamentação legal). Ponto central: as fórmulas ficam como expressões no banco (tabela `TratamentoTributario`, avaliadas com Apache JEXL3 em sandbox, ADR001), então a regra muda nos dados e não no código. Precisão numérica com BigDecimal (ADR003). Porta 8080, contexto `/api`, Swagger em `/api/swagger-ui.html`. Perfil `offline` exige gerar o banco `./calculadora/db/calculadora-pro.db` com `./mvnw flyway:migrate -Dflyway.configFiles=./flyway/flyway-pro.conf` antes de subir.
2. **calculadora-rtc-simples-nacional** (Java 21, Spring Boot 3.5.16, mesma base; versão 0.0.6). Calcula CBS/IBS para o Simples Nacional, com observabilidade (erros por item, códigos `VSN-`), consulta de atividades por anexo vigente em uma data, modelo de estado do Fator R (`NAO_APLICAVEL`, `OPCIONAL`, `INDISPONIVEL`, `OBRIGATORIO`, ADR011), processamento paralelo com virtual threads (ADR010) e perfil offline com comparador de versão. Porta 8082.
3. **calculadora-rtc-gerador-danfse** (Go 1.27, Echo, Folio para PDF; versão 1.0.0). Serviço HTTP que gera o DANFSe em PDF a partir do XML de uma NFS-e (rota `/api/danfse`, porta 8080). O núcleo é compartilhado entre HTTP e WebAssembly (ADR005), então também roda no navegador. Catálogo de localidades gerado e em memória, limite de tamanho do XML, logs JSON, health checks `/health/live` e `/health/ready`, OTel opcional. Baseado na NT 008 SE/CGNFSe (PDF em `docs/`).

## Grafo (graphify)

- Pasta: `graphify-out/` (`graph.json`, `graph.html`, `GRAPH_REPORT.md`).
- Construído com `graphify update .` (só AST, sem LLM, custo zero): 1003 arquivos de código, 6300 nós, 23302 arestas, 251 comunidades.
- **Não está no grafo**: 129 XSD, 24 XML, Dockerfiles, e os Markdown (READMEs, ADRs, roadmaps) e PDFs. Código Java, Go e SQL está. Incluir os documentos exige `/graphify --update`, que gasta token (decisão do dono, não feita).
- Para consultar: `graphify query "<pergunta>"`, `graphify path "A" "B"`, `graphify explain "X"` a partir desta pasta. As consultas voltam truncadas em ~2000 tokens; usar `--budget` ou perguntas mais estreitas.
- Hook do Claude instalado em `.claude/settings.json` e regras em `CLAUDE.md` desta pasta.
- Não rodar dois `graphify update` em paralelo.

## Onde parou

Clonagem, leitura dos READMEs e de ADRs-chave, e grafo concluídos. NÃO verificado: nenhum dos três projetos foi compilado, testado ou executado aqui (Java/Maven/Go e o banco SQLite não foram preparados). O entendimento acima vem de README, ADRs e do grafo, não de execução.

## O que falta (sugestão, nada pedido ainda)

1. Dono definir o trabalho único e o usuário do `praxis.contab`, e checar se não é módulo do `praxis.rh` (ver `../CLAUDE.md`).
2. Decidir se os Markdown/ADRs entram no grafo (custo de token).
3. Decidir se vale rodar os serviços localmente (exige JDK 21 e Go 1.27).

## Riscos e limites

- Os repos são da Receita Federal e mudam com a legislação; os clones são de 2026-11-18 e ficam defasados. Atualizar com `git pull` dentro de cada clone e `graphify update .`.
- Possível uso futuro: consumir as APIs ou os dados abertos como base de um produto. Checar a licença MIT (permite uso, exige manter o aviso) e se há termo de uso dos dados antes de depender deles.
- Clones rasos (`--depth 50`): histórico antigo não está disponível.

## Decisões abertas do dono

- Qual o trabalho único e o usuário do `praxis.contab`?
- Os Markdown e ADRs entram no grafo?
- Para que o dono quer entender esses repos (calcular imposto, emitir nota, outro)?

## Regras do dono e convenções

Regras de git (valem quando houver repositório): `master` é produção e `develop` é testes; trabalho novo em `feat/<nome>` ou `fix/<nome>` a partir de `develop`; ao terminar, merge em `develop` com `--no-ff` e a branch de trabalho é apagada; merge em `master` só a pedido explícito do dono; repositório novo nasce com `master` e `develop`; dentro de `Leke/` a principal é `main`, sem `develop`. Nunca push, deploy ou segredo sem pedido. Contexto da empresa e marca em `../CLAUDE.md`.

## Onde estão os detalhes

- ADRs: `repos/<repo>/docs/adr/`.
- Exemplos de uso da API: `repos/calculadora-rtc-regime-regular/docs/exemplos.md` e `repos/calculadora-rtc-simples-nacional/docs/exemplos.md`.
- Modelo ER: `repos/*/docs/modelos-er/`.
- Roadmap do Simples Nacional: dentro de `repos/calculadora-rtc-simples-nacional/`.
