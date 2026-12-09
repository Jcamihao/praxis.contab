# praxis.contab — Núcleo de integração e Conferência em lote: plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: superpowers:subagent-driven-development. Passos usam checkbox (`- [ ]`). Regras do dono (`~/.claude/CLAUDE.md`): dev com `haiku`, revisão e correção com `sonnet`, um subagente por vez, brief e contrato completos (nunca contexto implícito), agente principal revisa tudo no fim. Tarefas marcadas **[SEG]** exigem revisor sonnet obrigatório e mutantes.

**Goal:** Entregar a v1 do `praxis.contab`: o escritório sobe XMLs de NF-e/NFS-e de saída e recebe, por documento e item, o CBS/IBS/IS calculado pelas calculadoras oficiais da Receita, comparado com o que veio na nota.

**Architecture:** Monólito modular NestJS (módulos `integracao-rtc` e `conferencia`, fronteiras rígidas) + Postgres com RLS por escritório + Angular MVP. As calculadoras da Receita rodam em Docker na rede interna e o app só as chama por HTTP.

**Tech Stack:** NestJS 11, Prisma 6, Jest 30, Postgres 16, Angular 20 (Karma), Docker. Mesmas versões do `praxis.psi` (verificado nos `package.json`).

**Spec:** `docs/superpowers/specs/2026-11-18-praxis-contab-nucleo-conferencia-design.md`

## Global Constraints

- Código novo em `praxis.contab/` (`backend/`, `frontend/`, `infra/`), repositório próprio com `master` e `develop`. Trabalho em `feat/<nome>` a partir de `develop`; merge `--no-ff` em `develop` ao fechar; `master` só a pedido do dono. Sem push sem pedido. Commits em prosa normal, terminam com a linha de coautoria do harness.
- Os clones em `praxis.contab/repos/` são só leitura. Nunca editar.
- Tipos aceitos: NF-e e NFS-e padrão nacional, **só notas de saída** (cliente = emitente).
- Calculadora pelo CRT: `1` → simples-nacional, `3` → regime-regular, `2` → documento `pendente` (decisão aberta).
- Erro de item (`REG-`, `VSN-`) marca só o item como `erro`; o lote segue. Calculadora fora do ar: 2 tentativas com espera, depois `falha_temporaria`; nunca vira divergência.
- Limites: até 200 arquivos por envio, 5 MB por arquivo.
- XML e CNPJ nunca em log; só o id interno.
- Aviso fixo em toda tela de resultado: "cálculo simulado, apoio ao contador".
- Isolamento por `escritorioId` com RLS `ENABLE` + `FORCE`, roles `praxis_owner` e `praxis_app` (sem `BYPASSRLS`), contexto por `set_config(..., true)` dentro de transação, padrão do `praxis.psi/backend/src/prisma/tenant-prisma.service.ts`.
- Login e-mail+senha, bcrypt, cookie httpOnly, guard de CSRF (padrão do `praxis.psi/backend/src/auth/`). Sem 2FA.
- Valores monetários: string decimal ou `Decimal`, nunca `float`.
- Cada módulo é dono dos seus dados, sem FK nem join entre módulos; fala por interface pública (`index.ts`).
- Cada tarefa termina com build, lint e testes verdes do que tocou.

## Review Focus

Entradas que a spec implica e nenhuma tarefa óbvia cobriria (cada uma tem teste na tarefa dona):
1. Data do fato gerador antes de 2027-01-01: `aliquotasNominais` é proibido; a partir de 2027-01-01, obrigatório (Tarefa 4).
2. XML malicioso (entidade externa XXE, "billion laughs") ou acima de 5 MB: rejeitado sem expandir (Tarefa 5).
3. Mesmo XML enviado duas vezes ou em duas abas ao mesmo tempo: uma só conferência por chave de acesso (Tarefa 6).
4. Item sem NCM nem NBS, ou NCM não vinculada à cClassTrib: só o item vira `erro` (Tarefas 5 e 6).
5. Diferença de centavos por arredondamento: comparação em `Decimal`, divergência se `|nota - calculado| >= 0.01` (Tarefa 6; limite escolhido pelo plano, a confirmar com o dono).

---

### Tarefa 0: Spike dos Dockerfiles das calculadoras [bloqueia as demais]

**Files:**
- Create: `app/infra/calc-regime-regular/Dockerfile`, `app/infra/calc-simples-nacional/Dockerfile`, `app/infra/docker-compose.calc.yml`, `app/infra/SPIKE.md`

**Interfaces:**
- Produces: serviços `calc-regime-regular` (`:8080`) e `calc-simples-nacional` (`:8082`) na rede `praxis-contab`, contexto `/api`; imagens com a versão fixada (regime-regular `1.6.1`, simples-nacional `0.0.6`).

- [ ] **Step 1:** Dockerfile multi-stage do regime-regular (build com `./mvnw clean package`, geração do banco com `./mvnw flyway:migrate -Dflyway.configFiles=./flyway/flyway-pro.conf`, execução `java -Dspring.profiles.active=offline -jar target/api-regime-geral.jar` na raiz, para `./calculadora/db` ser achado). O contexto de build é o clone em `repos/`, só leitura.
- [ ] **Step 2:** Verificação: `curl -s localhost:8080/api/calculadora/dados-abertos/aliquota-uniao?data=2027-03-10` responde 200.
- [ ] **Step 3:** Dockerfile do simples-nacional. O banco vem de `DB_DOWNLOAD_URL` (não documentada). Investigar onde obtê-lo; não inventar URL. Verificação: `curl -s localhost:8082/api/versao` responde 200.
- [ ] **Step 4:** Registrar em `SPIKE.md` o que subiu, o que falhou e as variáveis. **Se o simples-nacional não subir, PARAR e levar ao dono:** (a) usar a instância oficial `https://piloto-cbs.tributos.gov.br/servico/calculadora-consumo/api/` (limite e SLA desconhecidos), ou (b) pedir o banco à Receita. Não seguir para a Tarefa 4 sem essa decisão.
- [ ] **Step 5:** Commit `chore: dockerfiles das calculadoras`.

### Tarefa 1: Repositório, contrato da API e esqueleto do back

**Files:**
- Create: `app/docs/contrato-api.md`, `app/docker-compose.yml` (Postgres 16 em `127.0.0.1:5437`), `app/docker/initdb/01-roles.sql`, `app/backend/` (Nest 11, Jest, ESLint), `app/docs/HANDOFF.md`

**Interfaces:**
- Produces (contrato, front e back leem o mesmo arquivo): `POST /auth/login {email,senha}` → 204 + cookie; `POST /auth/logout`; `GET /auth/me` → `{id,email,escritorioId,modulos:string[]}`; `GET|POST /clientes`; `POST /conferencias` (multipart `arquivos[]`) → `201 {id}`; `GET /conferencias` → `[{id,criadaEm,status,totais}]`; `GET /conferencias/:id` → documentos e itens; `POST /conferencias/:id/documentos/:docId/reprocessar` → 202; `GET /conferencias/:id/export.csv`. Erro padrão `{codigo,mensagem}`. Estados de documento: `pendente|processando|calculado|rejeitado|falha_temporaria`; estados de item: `ok|divergente|simulado|erro`.

- [ ] **Step 1:** (repo e branches já criados pelo controlador) Escrever `docs/contrato-api.md` com as rotas acima, corpos e códigos de erro (o front usa mock deste arquivo).
- [ ] **Step 2:** `01-roles.sql` com `praxis_owner` e `praxis_app` sem `BYPASSRLS`, banco `praxis_contab`.
- [ ] **Step 3:** Esqueleto Nest: `src/main.ts`, `src/app.module.ts`, `src/env.ts` (validação de variáveis na subida), `GET /saude`. Teste `saude.spec.ts`: responde `{status:'ok'}`.
- [ ] **Step 4:** `docs/HANDOFF.md` inicial (regras do dono, regras de git por extenso, como subir, verde atual).
- [ ] **Step 5:** Commit `chore: esqueleto do app`.

### Tarefa 2: Schema, RLS e contexto de tenant [SEG]

**Files:**
- Create: `backend/prisma/schema.prisma`, `backend/prisma/migrations/<ts>_base/migration.sql`, `backend/src/prisma/prisma.service.ts`, `backend/src/prisma/tenant-prisma.service.ts`
- Test: `backend/src/prisma/rls.spec.ts`

**Interfaces:**
- Produces: `TenantPrismaService.comEscritorio<T>(escritorioId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T>` (único lugar com `set_config('app.current_escritorio_id', ..., true)`). Tabelas conforme a spec seção 7: `Escritorio`, `Usuario`, `ModuloContratado`, `Cliente`, `Documento` (único `(escritorioId, chaveAcesso)`), `Conferencia`, `ConferenciaItem`; todas com `escritorioId`, sem FK entre módulos (só ids).

- [ ] **Step 1:** Teste que falha `rls.spec.ts`: com duas escritórios, `comEscritorio('A', tx => tx.cliente.findMany())` não retorna cliente do B; sem contexto retorna `[]`; INSERT com `escritorioId` de outro escritório é recusado pelo `WITH CHECK`.
- [ ] **Step 2:** Rodar e ver falhar (`npm test -- rls`).
- [ ] **Step 3:** Schema e migration com `ENABLE` + `FORCE ROW LEVEL SECURITY` e policy `escritorio_proprio` em todas as tabelas; `REVOKE ALL` e `GRANT` mínimo ao `praxis_app` (sem `DELETE`).
- [ ] **Step 4:** `TenantPrismaService` e rodar: verde.
- [ ] **Step 5 (mutante):** remover a policy de uma tabela e confirmar que `rls.spec.ts` quebra; restaurar. Registrar no relatório.
- [ ] **Step 6:** Commit `feat: schema com RLS por escritório`.

### Tarefa 3: Auth e contratação por módulo [SEG]

**Files:**
- Create: `backend/src/auth/{auth.module,auth.controller,auth.service,jwt-auth.guard,csrf.guard}.ts`, `backend/src/modulos/{modulos.module,modulo-requerido.decorator,modulo.guard}.ts`
- Test: `auth.spec.ts`, `modulo.guard.spec.ts`, `backend/test/fronteira.spec.ts`

**Interfaces:**
- Produces: `@ModuloRequerido('conferencia')` (decorator) e `ModuloGuard` (403 `{codigo:'MODULO_NAO_CONTRATADO'}` se `ModuloContratado.ativo` for falso); `JwtAuthGuard` põe `req.user = {id, escritorioId}`; `GET /auth/me` devolve `modulos`.

- [ ] **Step 1:** Testes: login correto devolve cookie httpOnly; senha errada 401 sem revelar qual campo; rota sem cookie 401; POST sem token CSRF 403; escritório sem o módulo `conferencia` recebe 403 `MODULO_NAO_CONTRATADO`; throttler barra a 6ª tentativa de login.
- [ ] **Step 2:** Rodar e ver falhar; implementar no padrão de `praxis.psi/backend/src/auth/`; rodar e ver verde.
- [ ] **Step 3:** `fronteira.spec.ts`: varre `src/*/**.ts` e falha se um arquivo de um módulo importar `src/<outro>/` que não seja o `index.ts` dele. Teste de que a regra pega: um fixture com import proibido faz o teste falhar.
- [ ] **Step 4 (mutante):** remover o `ModuloGuard` de uma rota de conferência e ver o teste de 403 quebrar.
- [ ] **Step 5:** Commit `feat: auth, csrf e contratação por módulo`.

### Tarefa 4: Núcleo `integracao-rtc`

**Files:**
- Create: `backend/src/integracao-rtc/{index.ts,tipos.ts,erros.ts,http-com-retry.ts,regime-regular.client.ts,simples-nacional.client.ts,rtc.facade.ts,aliquotas.service.ts}`
- Test: `*.spec.ts` ao lado; `backend/test/contrato-rtc.spec.ts` (contra Docker real, marcado `@contrato`)

**Interfaces:**
- Produces (único que o resto do app importa, via `index.ts`):
  ```ts
  type Calculadora = 'REGIME_REGULAR' | 'SIMPLES_NACIONAL';
  interface ItemRtc { numero: number; ncm?: string; nbs?: string; cst: string; cClassTrib: string; baseCalculo: string; quantidade?: string; unidade?: string }
  interface OperacaoRtc { id: string; dhFatoGerador: string; uf: string; codigoUf: number; municipio: number; crt: 1 | 3; tpDoc?: string; itens: ItemRtc[] }
  interface ResultadoItemRtc { numero: number; estado: 'SIMULADO' | 'ERRO'; vCbs?: string; vIbs?: string; vIs?: string; memoriaCalculo?: string; erro?: { codigo: string; descricao: string } }
  interface ResultadoRtc { calculadora: Calculadora; versao: string; itens: ResultadoItemRtc[] }
  class RtcIndisponivelError extends Error {}
  class RtcFacade { calcular(op: OperacaoRtc): Promise<ResultadoRtc> }
  ```
- `RtcFacade.calcular` escolhe a calculadora pelo `crt` e preenche `aliquotasNominais` (via `AliquotasService`, endpoints `dados-abertos/aliquota-*`) **só** quando `dhFatoGerador >= 2027-01-01`.

- [ ] **Step 1:** Testes unitários com servidor HTTP falso: (a) `crt:3` chama `POST /api/calculadora/observabilidade/regime-geral`, `crt:1` chama `.../simples-nacional`; (b) data `2026-12-31` envia item **sem** `aliquotasNominais`, data `2027-03-10` envia **com**; (c) 503 duas vezes e 200 na terceira: sucesso após 2 tentativas; 503 três vezes: lança `RtcIndisponivelError`; (d) item com `REG-011` vira `estado:'ERRO'` com `erro.codigo='REG-011'` e os outros itens seguem; (e) `versao` vem de `GET /versao`.
- [ ] **Step 2:** Rodar e ver falhar; implementar; rodar e ver verde.
- [ ] **Step 3:** Contrato real: `contrato-rtc.spec.ts` sobe os serviços da Tarefa 0 e usa a operação de `repos/calculadora-rtc-regime-regular/docs/exemplos.md` como golden file (4 itens, o 4º com erro). **Achado da Tarefa 0 (verificado):** o banco gerado só tem vigência 2026; `aliquota-uniao?data=2027-03-10` devolve 404. O golden usa `dhFatoGerador` de 2026 (sem `aliquotasNominais`, que é proibido antes de 2027); o caminho de 2027 fica coberto só pelo servidor falso do Step 1 até existir banco com 2027. Esperado: itens 1 a 3 `SIMULADO`, item 4 `ERRO` (ajustar os cClassTrib se a vigência de 2026 não os aceitar, e anotar). Confirmar o mapeamento `tpDoc`/`tpRegimeIBSCBS` do simples-nacional lendo a NT 2026.005 e anotar no relatório.
- [ ] **Step 4:** Commit `feat: núcleo de integração com as calculadoras`.

### Tarefa 5: Importador de XML

**Files:**
- Create: `backend/src/conferencia/importador/{importador-xml.ts,nfe.parser.ts,nfse-nacional.parser.ts,tipos.ts}`, fixtures `backend/test/fixtures/xml/*.xml` (**fictícios**)
- Test: `importador-xml.spec.ts`

**Interfaces:**
- Produces: `extrairDocumento(xml: Buffer): DocumentoExtraido` ou lança `XmlRejeitadoError{motivo}`;
  `ItemExtraido = { numero: number; ncm?: string; nbs?: string; cst: string; cClassTrib: string; baseCalculo: string; quantidade?: string; unidade?: string }` (mesmos campos de `ItemRtc`, copiados, sem importar o núcleo);
  `DocumentoExtraido = { tipo: 'NFE' | 'NFSE'; chaveAcesso: string; emitenteCnpj: string; crt: 1 | 2 | 3; uf: string; codigoUf: number; municipio: number; dhFatoGerador: string; itens: ItemExtraido[]; gruposNota?: Record<number, { vCbs?: string; vIbs?: string; vIs?: string }> }`. Usa `fast-xml-parser` com entidades desligadas.

- [ ] **Step 1:** Testes: NF-e válida extrai CNPJ, CRT, itens (NCM, CST, cClassTrib, base) e `gruposNota` quando a nota traz IBS/CBS; NFS-e nacional extrai NBS; XML bem formado mas de outro tipo (ex.: CT-e) lança `XmlRejeitadoError` com motivo `TIPO_NAO_SUPORTADO`; XML quebrado `XML_INVALIDO`; XML com `<!ENTITY>` externa e com "billion laughs" lançam `XML_INVALIDO` em menos de 1 s sem consumir memória relevante; arquivo de 5 MB + 1 byte `ARQUIVO_GRANDE`; item sem NCM e sem NBS é extraído com `ncm`/`nbs` ausentes (quem erra é a Tarefa 6, não o parser).
- [ ] **Step 2:** Rodar e ver falhar; implementar; rodar e ver verde.
- [ ] **Step 3:** Commit `feat: importador de XML NF-e e NFS-e nacional`.

### Tarefa 6: Serviço da Conferência [SEG]

**Files:**
- Create: `backend/src/conferencia/{conferencia.module.ts,index.ts,conferencia.service.ts,processador.ts,comparador.ts,mapeador-operacao.ts}`
- Test: `comparador.spec.ts`, `processador.spec.ts`, `conferencia.service.spec.ts`

**Interfaces:**
- Consumes: `RtcFacade`, `OperacaoRtc`, `ResultadoRtc`, `RtcIndisponivelError` (Tarefa 4); `extrairDocumento`, `DocumentoExtraido` (Tarefa 5); `TenantPrismaService.comEscritorio` (Tarefa 2).
- Produces:
  ```ts
  class ConferenciaService {
    criar(escritorioId: string, arquivos: { nome: string; conteudo: Buffer }[]): Promise<{ id: string }>; // valida até 200 arquivos; descarta chave repetida; processa em segundo plano com concorrência 3
    reprocessar(escritorioId: string, conferenciaId: string, documentoId: string): Promise<void>;
  }
  function comparar(nota: string | undefined, calculado: string | undefined): { estado: 'ok' | 'divergente' | 'simulado'; diferenca?: string } // sem grupo na nota → 'simulado'; |dif| >= 0.01 → 'divergente'
  ```

- [ ] **Step 1:** Testes: `comparar('10.00','10.004')` → `ok`; `comparar('10.00','10.01')` → `divergente` com `diferenca:'0.01'`; `comparar(undefined,'5.00')` → `simulado`; documento sem cliente cadastrado → `pendente`; CRT 2 → `pendente`; `RtcIndisponivelError` → `falha_temporaria` e o item **não** vira divergente; item `ERRO` não derruba os outros; mesma chave de acesso enviada duas vezes (sequencial e em `Promise.all`) gera um só `Documento`; 201 arquivos → erro `LIMITE_ARQUIVOS`; `reprocessar` de `falha_temporaria` com calculadora de volta chega a `calculado`.
- [ ] **Step 2:** Rodar e ver falhar; implementar; rodar e ver verde. Resultados guardam `versao` e `calculadora` por conferência.
- [ ] **Step 3 (mutante):** trocar `>= 0.01` por `> 0.01` e ver o teste de borda quebrar; remover o `escritorioId` de uma query e ver o teste de isolamento da Tarefa 2 pegar.
- [ ] **Step 4:** Commit `feat: serviço de conferência`.

### Tarefa 7: API da Conferência, Clientes e CSV

**Files:**
- Create: `backend/src/conferencia/{conferencia.controller.ts,clientes.controller.ts,csv.ts}`
- Test: `conferencia.controller.spec.ts` (supertest), `csv.spec.ts`

**Interfaces:**
- Consumes: contrato da Tarefa 1; `ConferenciaService` (Tarefa 6); `ModuloGuard`/`JwtAuthGuard` (Tarefa 3). Todas as rotas com `@ModuloRequerido('conferencia')`.
- Produces: `LinhaConferencia = { documento: string; item: number; ncmNbs: string; cst: string; cClassTrib: string; base: string; vCbsNota?: string; vCbsCalculado?: string; vIbsNota?: string; vIbsCalculado?: string; estado: 'ok' | 'divergente' | 'simulado' | 'erro'; erro?: string }` e `toCsv(itens: LinhaConferencia[]): string` com colunas `documento;item;ncm_nbs;cst;cclasstrib;base;vcbs_nota;vcbs_calculado;vibs_nota;vibs_calculado;estado;erro` (separador `;`, vírgula decimal, UTF-8 com BOM; formato a confirmar com o dono).

- [ ] **Step 1:** Testes: upload multipart devolve 201 e `{id}`; sem cookie 401; sem módulo 403; usuário do escritório B pedindo conferência do A recebe 404; CSV escapa `;` e aspas dentro de campo.
- [ ] **Step 2:** Rodar e ver falhar; implementar; rodar e ver verde.
- [ ] **Step 3:** Atualizar `docs/contrato-api.md` se algo mudou, e avisar o front por `SendMessage` se mudou.
- [ ] **Step 4:** Commit `feat: api de conferência e clientes`.

### Tarefa 7b (nova, 2026-12-05): Calculadora 1.7.2, commit fixo e base da NFS-e [SEG: não; mexe em centavos]

Origem: `docs/pesquisa-corvo-nfse.md`, itens 1 a 5. Rodar depois da Tarefa 7 e antes da Tarefa 10.

- [ ] **Step 1:** Spike: subir a calculadora regime regular 1.7.2/V0073 (Java 25), fixar `RTC_COMMIT` no Dockerfile e parar o build se a tag mudar. Testar também a 1.7.3 contra datas de 2027 e registrar o resultado (não adotar sem decisão do dono).
- [ ] **Step 2:** Ajustar o `rtc.facade.ts` para `tribCalc.IBSCBS.memoriaCalculo` (formato novo e antigo) e reconferir os testes de arredondamento do comparador.
- [ ] **Step 3:** NFS-e: calcular a base de IBS/CBS por `POST /calculadora/nfse/base-calculo` antes do regime-geral; teste com os dois casos (com e sem desconto e ISS).
- [ ] **Step 4:** Disjuntor em torno da calculadora e (se couber) validação de NBS/CST/cClassTrib/cIndOp como novo apontamento.
- [ ] **Step 5:** Atualizar `docs/contrato-api.md` e `docs/HANDOFF.md`; merge `--no-ff` em `develop`.

### Tarefa 8: Frontend base, login e clientes (paralela às Tarefas 6 e 7, contra o mock do contrato)

**Files:**
- Create: `app/frontend/` (Angular 20, standalone, Karma), `src/app/{auth,clientes,comum}/`, `src/styles.scss` (tokens de `marca/styles.css`: preto `#0B0B0C`, branco, azul `#38B6FF`, Red Hat Display/Text)
- Test: `*.spec.ts` ao lado

**Interfaces:**
- Consumes: `docs/contrato-api.md` (Tarefa 1), via `proxy.conf.json` para `/auth` e `/clientes`.
- Produces: `AuthService.login(email, senha)`, guard de rota `autenticado`, tela de clientes (lista e cadastro com CNPJ, CRT, UF, município).

- [ ] **Step 1:** Testes: rota protegida redireciona ao login sem sessão; login com erro mostra mensagem; cadastro de cliente com CNPJ inválido bloqueia o envio (validação de dígitos verificadores).
- [ ] **Step 2:** Rodar e ver falhar; implementar; rodar e ver verde (`ng test --watch=false`, `ng lint`, `ng build`).
- [ ] **Step 3:** Commit `feat: front base, login e clientes`.

### Tarefa 9: Frontend da Conferência

**Files:**
- Create: `frontend/src/app/conferencia/{nova,lista,detalhe}/`, componente `aviso-simulado`
- Test: `*.spec.ts` ao lado

**Interfaces:**
- Consumes: `POST /conferencias`, `GET /conferencias`, `GET /conferencias/:id`, `POST .../reprocessar`, `export.csv` (contrato).
- Produces: telas Nova conferência (arrastar vários XMLs, barra o 201º arquivo e arquivo > 5 MB antes de enviar), Conferências (lista com status, atualiza por consulta a cada 3 s enquanto houver `processando`), Detalhe (itens com divergência, erro, memória de cálculo; botão reprocessar nos `falha_temporaria`; botão CSV).

- [ ] **Step 1:** Testes: `aviso-simulado` com o texto exato "cálculo simulado, apoio ao contador" aparece em Detalhe; envio de 201 arquivos é barrado no cliente; documento `falha_temporaria` mostra "reprocessar" e `rejeitado` mostra o motivo; a consulta periódica para quando não há `processando`.
- [ ] **Step 2:** Rodar e ver falhar; implementar; rodar e ver verde (test, lint, build).
- [ ] **Step 3:** Commit `feat: front da conferência`.

### Tarefa 10: Integração real, ponta a ponta e fechamento (agente principal)

**Files:**
- Create: `app/e2e/lote-misto.spec.ts`, `app/e2e/xml/*.xml` (fictícios); Modify: `app/docs/HANDOFF.md`

- [ ] **Step 1:** Subir tudo: Postgres, as duas calculadoras (Tarefa 0), back e front.
- [ ] **Step 2:** `lote-misto.spec.ts`: login, cadastra dois clientes (um CRT 1, um CRT 3), envia 5 XMLs (NF-e Simples, NF-e regime regular, XML inválido, NF-e de CNPJ sem cliente, NF-e com item de erro). Esperado: `calculado`, `calculado`, `rejeitado`, `pendente`, `calculado` com um item `erro`. Detalhe mostra o aviso; CSV baixa.
- [ ] **Step 3:** Revisão final do agente principal: lê todos os diffs, roda build, lint e testes de back e front, roda o ponta a ponta real, roda `ponytail-review`, confere os critérios 1 a 5 da seção 11 da spec.
- [ ] **Step 4:** Atualizar `docs/HANDOFF.md` (estado, verdes, o que falta: módulo NFS-e, notas de entrada, CRT 2, hospedagem).
- [ ] **Step 5:** Merge em `develop` com `--no-ff`, testes de novo na `develop`; **sem push nem deploy** sem pedido.

## Ordem de execução e modelos

0 → 1 → 2 → 3 → 4 → 5 → 6 → 7; a Tarefa 8 pode correr em paralelo a 6 e 7 (usa o mock do contrato); 9 depois de 7 e 8; 10 por último. Dev `haiku`; revisor e corretor `sonnet` em toda tarefa, obrigatório e com mutantes nas **[SEG]** (2, 3, 6). Se o haiku gerar muito retrabalho num tipo de tarefa, avisar o dono e propor sonnet para esse tipo.

## Fase 2 (planejada, sem tarefas ainda): módulo `emissao`

Prioridade atual (2026-12-08): adiar as Tarefas 8, 9 e 10 e iniciar o desenho da Fase 2 enquanto as telas são planejadas. A implementação continua sujeita às decisões do dono e às dependências técnicas.

Decisão do dono em 2026-12-05: versão própria de emissão de notas, inspirada no Corvo. Direção, blocos, riscos e decisões abertas estão na seção 15 da spec. Spec própria aprovada em 2026-12-09: `docs/superpowers/specs/2026-12-09-praxis-contab-emissao-design.md`; plano de tarefas: `docs/superpowers/plans/2026-12-09-praxis-contab-emissao.md`. As Tarefas 7 e 7b estão concluídas; as telas (8 a 10) seguem adiadas.
