# HANDOFF: praxis.contab (app)

Passagem de bastão. Quem continua o trabalho lê este arquivo primeiro. Quando o estado mudar de forma relevante, atualizar aqui e commitar junto.

## Ponto de retomada imediato (atualizado em 2026-12-23)

- **Versão 0.2.0** (tag `v0.2.0`, ver `CHANGELOG.md`). A `develop` do remoto está em `3c23694` (push de 2026-12-23, com a revisão final da Fase 2). A `master` do remoto só tem o commit inicial: o merge da `develop` na `master` não foi feito (só com pedido explícito do dono).
- **Tarefa 10 Step 2 (revisão final do agente principal): FEITA em 2026-12-23.** Feixes: suíte completa rodou em paralelo e ficaram vermelhos 5 testes de duas suítes que compartilham a fila real do banco (`emissao-pedidos-fluxo` e `repositorio-pedidos-prisma` roubavam pedidos entre si via `reivindicarProximo`, que é global por desenho no modo worker). Correções mergeadas (merges `219ed37` e `3c23694`):
  - `3bdd4e8`: Jest serial (`maxWorkers: 1` no config). Suíte completa determinística: **1093/1093 verdes**, ~50 s. O ganho do paralelismo (14 s) não vale teste intermitente.
  - `6b4d566`: `dominio/cancelamento.spec.ts` tinha um byte NUL literal no template de teste de controle, que fazia o git guardar o arquivo como **binário** (diff ilegível). Trocado pelo escape `\u0000` (mesmo valor de string); fonte em ASCII.
  - `4c1ab9b` **[bug real]**: `eventoCancelamentoConfirmado` (`protocolo-sefin.ts`) casava `101101` como dígito solto em qualquer XML de evento da nota. Outro evento (ex. `e105102`, cancelamento por substituição, fora do escopo da fase) com `101101` em timestamp ou protocolo viraria `CANCELADA` sem cancelamento real. Ancorado no grupo `<e101101>` do leiaute 1.02 (XSD `tiposEventos_v1.02.xsd:135` — nota: NÃO existe `tpEvento` no leiaute 1.02) com spec de falso-positivo. TDD: RED com o regex solto, GREEN com a âncora.
  - Revisão final do diff inteiro da Fase 2 por subagente (`24821b2..c1175a1`, código de `src/emissao`): nenhum outro defeito de correção; segurança da spec §6 revisada sem achado (envelope com AAD, mTLS sem cache de PEM, RLS FORCE + worker só-leitura, logs limpos); over-engineering: nada que justifique corte. Dois "yagni" menores anotados e deixados de propósito: `Retry-After` HTTP-date ignorado no classificador (fallback 5 s; ajustar quando o fio real confirmar o formato) e `fields: 1` no interceptor de upload. Relatório completo: `.superpowers/sdd/2026-12-09-praxis-contab-emissao/revisao-final.md` (fora do rastreio, `.superpowers/` é gitignored).
  - Verde verificado 2026-12-23 (eu, Node 22.23.3 via nvm, Postgres descartável em 127.0.0.1:5447/5448, depois removidos): `npm test` 1094/1094 serial, `tsc --noEmit`, `nest build`, eslint e prettier limpos. Review Focus 1 a 5 confirmados um a um com teste (item 5 é o bug corrigido acima). `camadas.spec.ts` verde dentro da suíte. Mutante do fix: soltar o regex de novo quebra o spec novo (RED provado antes do GREEN).
  - **Limitações desta sessão:** o harness atual não tem os modelos haiku/sonnet das regras do dono — subagente rodou com o único modelo disponível. A releitura dos diffs por subagente é de um modelo só; a conferência dos 3 fixes é minha (li o código de cada um, rodei RED/GREEN e a suíte).
- **Próximo passo:** **Tarefa 10 Step 1 — ensaio em produção restrita**, bloqueado pelo dono: precisa do **certificado A1 de teste** (e token/acesso à produção restrita da Sefin); nunca no repositório nem no chat. Sem ele, o critério de sucesso da spec ("emitir uma nota real em produção restrita") fica não verificado. **Tarefa 6b** segue bloqueada pela decisão 6 (IBS/CBS, em `docs/PROMPT-TELAS.md`).

- **Tarefa 7 (baixar XML e PDF): pronta e mergeada** (merge `e9d4f10`). Rotas `GET /emissoes/:id/documentos/xml|pdf`, PDF pelo gerador oficial Go em Docker (tag 1.0.0, commit `8d79e6b` verificados no build). Verde em 2026-12-22 (eu): baixar-documento 9/9, gerador-pdf 6/6, repositorio-documentos-prisma 4/4, emissoes.controller 31/31, filtro 15/15, camadas 18/18, env 30/30, chave-mestra-env 12/12; `tsc --noEmit`, `nest build` e eslint limpos. Mutantes: flag de cancelada e regex do nome de arquivo — ambos mortos. NÃO verificado: build da imagem `infra/danfse` (não construí por máquina leve; receita é a do Dockerfile oficial do repo, com verificação de commit), PDF real renderizado pelo serviço Go, e PDF de cancelada com canhoto (stc=2) só verificado no contrato da URL.
- **Tarefa 8 (cancelamento): pronta e mergeada** (merge `5f3574f` de `feat/emissao-cancelamento` em 2026-12-22; branch local apagada). Rota `POST /emissoes/:id/cancelamento` (202, `Idempotency-Key`; `AUTORIZADA`→`CANCELANDO`), worker monta/assina o `pedRegEvento` 101101 (`AssinadorXmlDsig` agora assina `infDPS` **ou** `infPedReg`; validador com `ESQUEMA_EVENTO`), envia em `POST /nfse/{chave}/eventos`, aceita→`CANCELADA` (evento da Sefin guardado como documento `EVENTO_CANCELAMENTO`), rejeita→volta `AUTORIZADA` com motivos, incerto→consulta `GET /nfse/{chave}/eventos` antes de reenviar. Migration `20261222120000_emissao_cancelamento` (coluna `cancelamento` JSONB + tipo de documento). Prazo local **não** é fixado: decisão da Sefin (E0822); hook `EMISSAO_PRAZO_CANCELAMENTO_DIAS` (decisão aberta 8 em `docs/PROMPT-TELAS.md`; campo do convênio municipal segue não verificado — pergunta 5 do dono). Verde em 2026-12-22 (eu): suíte emissao 602/602 (47 suítes; novos: cancelamento domínio 12, montador-evento 7, solicitar-cancelamento 15, processar-cancelamento 13, HTTP cancelamento 10, fluxo +3, repositório +4, protocolo +7, cliente-http +5), auth/conferencia/rtc/prisma verdes (856 no total com contrato excluído), `tsc`, `nest build` e eslint limpos. Mutantes do plano: pular checagem de prazo e enviar evento sem consultar — ambos mortos. NÃO verificado: consulta/rota de eventos contra a Sefin real (campos JSON do `GET .../eventos` são palpite documentado em `protocolo-sefin.ts`; só produção restrita confirma), prazo por município (valor do convênio nunca lido).
- **Tarefa 9 (entrega à Conferência): pronta e mergeada** (merge `344c89d` de `feat/emissao-entrega-conferencia` em 2026-12-22; branch local apagada). Porta `dominio/portas/entrega-conferencia.ts` (`EntregaConferencia.entregar({escritorioId, clienteId, xmlAutorizado})`); `ProcessarPedido` chama a entrega **depois** do commit da transição para `AUTORIZADA` (envio e consulta da INCERTA; nunca na volta `CANCELANDO→AUTORIZADA`, e não entrega se a transição perdeu a corrida). Adaptador `infra/conferencia/entrega-conferencia-adaptador.ts` usa só a interface pública da Conferência: lê a chave com `extrairDocumento`, pula se `chaveJaRecebida` (leitura nova em `ConferenciaService`, evita conferência vazia na repetição) e chama o mesmo `criar` do upload (`nfse-<chave>.xml`; a unique `(escritorioId, chaveAcesso)` é a garantia final). Falha transitoria: 5 novas tentativas em segundo plano (30 s a 6 h, timers `unref`, canceladas no `onModuleDestroy`); esgotou = logado, nota segue autorizada e o upload do XML é a recuperação; XML ilegivel = lanca sem tentar de novo. Verde em 2026-12-22 (eu): emissao 615/615 (49 suítes; novos: adaptador 6, processar +5, integração real adaptador+ConferenciaService+Postgres 2) e conferência 183/183 intactos, `tsc`, `nest build` e eslint limpos. Mutantes: tirar o pre-check de duplicata e sumir com o try/catch da entrega — ambos mortos nos testes certos. NÃO verificado: entrega sob processo reiniciado com tentativa pendente no timer (limitação aceita: fila é em memória; upload do XML recupera sem duplicar) e o fluxo com o `ConferenciaService` real do app montado por Nest (a integração monta o serviço na mão).
- **Próximo passo:** **Tarefa 10** (ensaio em produção restrita com o certificado de teste do dono + revisão final do plano; sem certificado, fica pendente e é dito aqui). Tarefa 6b segue bloqueada pela decisão 6 (IBS/CBS). *(Este item foi concluído em 2026-12-23: Step 2 feito, ver dois blocos acima; Step 1 segue aguardando o certificado.)*

- **Branch (2026-12-22, histórico):** `develop` (merge `e9d4f10` da `feat/emissao-documentos`; branch local apagada após o merge, como sempre). Estado atual do remoto e das correções de 2026-12-23: ver "Versão" no topo deste bloco.
- **Divisão de trabalho (dono, 2026-12-20):** eu faço só o backend. O front será feito depois pelo Claude Code Design, em **Angular**, a partir de `docs/PROMPT-TELAS.md`. Toda task que exija algo no front atualiza esse arquivo (seção da tela, changelog e data).
- **Fase 2 (emissão de NFS-e), plano em `docs/superpowers/plans/2026-12-09-praxis-contab-emissao.md`:** Tarefas 0 a 5, 6a e 7 prontas em `develop`.
  - T1 fundação e T2 cofre de certificados A1: ver seção 6.
  - **T3 (2026-12-20):** `MontadorDpsNacional` (leiaute 1.02), `ValidadorXsdNacional` (xmllint-wasm contra `backend/vendor/xsd-sefin/1.02`, hash em `FONTE.md`) e `AssinadorXmlDsig` (xml-crypto). Portas `MontadorDps`, `ValidadorXsd` (assíncrono), `AssinadorXml`. Rejeita DOCTYPE, comentário, CDATA e mais de um `infDPS` antes de abrir o cofre.
  - **T4 (2026-12-20):** porta `ClienteSefin` (`enviarDps`, `consultarPorDps`, `enviarEvento(chaveAcesso, xmlAssinado, c)`; a ordem difere do plano). Implementação em `backend/src/emissao/infra/sefin/`: `CanalMtls` (Agent novo por chamada, material do cofre sempre limpo), classificador (timeout/5xx/ilegível = `INCERTA`, nunca `REJEITADA`; 429 respeita `Retry-After` sem abrir o disjuntor; 401/403 = `REJEITADA` com `ACESSO_NEGADO`), disjuntor próprio, `protocolo-sefin.ts` (único lugar com campos e caminhos do fio). Variáveis: `EMISSAO_SEFIN_URL` (https) e `EMISSAO_SEFIN_CA` (caminho de PEM com as ACs). Sem a URL, `ClienteSefinNaoConfigurado` falha só no uso. Sefin falsa HTTPS em `backend/test/sefin-falsa.ts`. Revisado por sonnet (7 defeitos corrigidos).
    - **T5 (2026-12-21):** pedidos de emissão. Domínio: `EstadoPedido` (PENDENTE, ENVIANDO, AUTORIZADA, REJEITADA, INCERTA, CANCELANDO, CANCELADA; inclui PENDENTE→REJEITADA, desvio do plano), `NumeroDps`, `Serie`, `montarIdDps`, `formatarDhEmi` (Brasília -03:00 fixo, agora menos 60 s, não verificado). Aplicação: `SolicitarEmissao` (idempotência por chave: hash cobre cliente e dados; repetição devolve o pedido sem revalidar certificado; CNPJ do prestador = CNPJ do cliente; dados validados antes de reservar número) e `ProcessarPedido` (um passo; nunca reenvia na dúvida: exceção no envio, ENVIANDO expirado e INCERTA só consultam; E0014 volta para INCERTA; montar/validar/assinar antes de ENVIANDO). Infra: `RepositorioPedidosPrisma` (criarComNumero atômico com FOR NO KEY UPDATE, transitar condicional com XML na mesma transação), reivindicação em duas etapas com FOR UPDATE SKIP LOCKED e lease de 120 s, `LacoEmissao` (desligado por padrão; liga com `EMISSAO_WORKER_INTERVALO_MS`, 1 a 3600000), `CalculadorHashSha256`. Variáveis novas: `EMISSAO_WORKER_INTERVALO_MS`, `EMISSAO_AMBIENTE` (padrão PRODUCAO_RESTRITA). Migration `20261212120000_emissao_reivindicar`.
  - **Decisão de segurança (dono, 2026-12-21, opção 1):** `Escritorio` tem RLS FORCE e não há role BYPASSRLS, então a função SECURITY DEFINER do plano não serve. Foi criada a policy `modo_worker_leitura` (só SELECT, só `praxis_app`, ativa com `app.modo_worker='on'`), escrita só em `TenantPrismaService.comModoWorker`. A listagem de escritórios elegíveis lê só `escritorioId`; a reivindicação roda por escritório com a RLS normal.
- Verde da T3 e T4 (conferido pelo agente principal, 2026-12-20): assinador 20, validador 6, leitor-pfx 8, protocolo 31, classificador 24, disjuntor 8, cliente 29 (15 execuções seguidas sem falha), ler-ca 3, env 19, camadas 18; `tsc --noEmit`, eslint, prettier e `nest build` limpos; import do `dist` ok. Suíte inteira não rodada.
  - **T6a (2026-12-21):** rotas `POST /emissoes` (202; cabeçalho `Idempotency-Key` obrigatório), `GET /emissoes/:id` e `GET /emissoes?clienteId=&cursor=&limite=` (cursor por criadoEm+id, limite 1 a 100). Casos de uso `EmitirNfse` (prestador montado do cadastro do cliente, nunca do corpo; só CRT 1) e `ConsultarEmissao`. Filtro único `ErrosDominioFiltro` traduz erros de domínio. Dívida de fronteira da T2 paga: `LeitorClienteConferencia` lê só pela interface pública de `conferencia` (`ClientesService.obter`); adaptador Prisma apagado. Contrato em `docs/contrato-api.md`; telas em `docs/PROMPT-TELAS.md` seção 2.7. Revisão sonnet: 3 defeitos corrigidos (400 sem chave antes de checar cliente, limites de tamanho do DTO, `tomador: null`). Também corrigido flaky do PFX temporário (removido antes da resposta).
- **Verde da T6a (2026-12-21, agente principal, Postgres descartável em 127.0.0.1:5447, já removido):** emissoes.controller 27, filtro 15, emitir-nfse 9, consultar-emissao 4, cursor 8, leitor-cliente-conferencia 3, certificados.controller 12, solicitar 17, processar 19, repositório 21, fluxo 5, emissao-rls 22, camadas 18, conferencia.controller 2, env 30, fronteira 28; `tsc`, eslint, prettier e `nest build` limpos; corrida de 10 POST paralelos com a mesma chave = 1 pedido e 1 número. Mutantes (subagente): 7 mortos, 1 equivalente (GET sem filtro de escritório, coberto pela RLS FORCE). Sem POST concorrente por HTTP real fora do spec.
- **Verde da T5 (2026-12-21, agente principal, Postgres descartável em 127.0.0.1:5447, já removido):** repositório 21, fluxo 5, emissao-rls 22, modo-worker 7, rls 39, laço 7, hash 3, processar-pedido 19, solicitar-emissao 17, camadas 18, env 30; concorrência repetida 15 vezes sem falha (subagente) e 3 vezes (revisor); `tsc`, eslint, prettier e `nest build` limpos. Mutantes (subagente): 8 mortos, 1 equivalente (`obterPorChave` sem filtro de escritório, coberto pela RLS). Suíte inteira e fusos diferentes não rodados (dono prefere um fuso e só arquivos tocados).
- **Próximo passo:** **Tarefa 6b** (cálculo pré-emissão de IBS/CBS pelo `integracao-rtc`), **bloqueada por decisão do dono**: a DPS montada hoje não leva o grupo IBS/CBS e `DadosNota` não tem CST nem `cClassTrib`; é preciso decidir quem informa a classificação e em que tela (decisão aberta 6 em `docs/PROMPT-TELAS.md`). Sem essa decisão, seguir com a **Tarefa 7** (baixar XML e PDF; PDF pelo gerador oficial em Go, em Docker) e a **Tarefa 8** (cancelamento). Cada uma que tenha rota atualiza `docs/PROMPT-TELAS.md`. Para testes com banco: Postgres descartável (`docker run --rm`, porta livre conferida com `ss -ltn`, `--memory 384m --cpus 0.5`, montando `docker/initdb`), `prisma migrate deploy` com `DATABASE_URL_OWNER` e variáveis `DATABASE_URL`, `DATABASE_URL_OWNER`, `DATABASE_URL_ADMIN`, `JWT_SECRET`, `EMISSAO_CHAVE_MESTRA`, `PORT`.
- **NÃO verificado / riscos novos (T3 a T6a):**
  - Só cliente CRT 1 emite; o cadastro aceita CRT 1, 2 e 3 (MEI = CRT 1 aqui). Cliente com CRT diferente recebe 422 `REGIME_NAO_SUPORTADO`.
  - O resumo do pedido não traz valor, descrição nem tomador (lacuna conhecida para as telas).
  - O interceptor de upload do certificado não remove o arquivo temporário se o cliente cancelar a resposta depois do upload (risco baixo; um `finalize` resolveria).
  - Rotas ainda não existem para cancelar nem pré-visualizar IBS/CBS (baixar XML/PDF já existe na branch `feat/emissao-documentos`).
  - Pedido com `dados` corrompido no banco vira `DadosPedidoCorrompidos` e é reivindicado de novo a cada 120 s, sem estado terminal nem alarme. Decidir antes de ligar o worker em produção.
  - INCERTA não tem teto de tentativas de consulta (backoff máximo de 1 h). `tentativas` em INCERTA conta consultas e só serve ao backoff.
  - A listagem de escritórios em modo worker usa `ORDER BY random() LIMIT 50`; o plano da consulta com volume real não foi medido.
  - `bloqueioMs` (300 s) deve ficar maior que o pior caso do envio (3 x 30 s + 2 esperas de 429 de até 30 s); revisar se o timeout do canal mudar.
  - O prefixo `E0014` (DPS duplicada) como código de rejeição não está verificado contra a Sefin real.
  - O provider do módulo e o laco ligado não têm teste de boot do Nest.
  - Algoritmos da assinatura (`rsa-sha256`, `sha256`, `exc-c14n`) são **provisórios** (decisão do dono, 2026-12-20): fontes oficiais divergem (`docs/pesquisa-sefin-nfse.md` 2.2). Isolados em `ConfigAssinatura`.
  - Todo o fio da Sefin (nomes dos campos JSON, caminhos, códigos HTTP, limite de taxa, URL base, versão de leiaute aceita na restrita) é suposição isolada em `protocolo-sefin.ts` e `classificador-erros.ts`. Só um envio real na produção restrita, com certificado A1 de verdade, confirma.
  - Cadeia ICP-Brasil: sem `EMISSAO_SEFIN_CA` vale o repositório padrão do Node, que pode não ter as ACs; a conexão falha de forma segura.
  - Caminho da `Signature`: Anexo I e XSD divergem; seguido o XSD (irmã de `infDPS`).
  - Campos da DPS sem valor em `DadosDps` usam o menor valor válido do XSD (`indDest=0`, `finNFSe=0`, `regEspTrib=0`, `tribISSQN=1`, `tpRetISSQN=1`, `IBSCBS` omitido; MEI=2 e SN=3 em `opSimpNac`).
  - Chave PEM e senha ficam no heap até o GC (string não se zera); só o PFX é zerado. Limitação aceita.
  - Testes de rede usam timeout real de 300 ms: podem ficar instáveis em máquina carregada.
  - `canal-mtls.ts` não tem spec próprio (coberto pelo cliente) e o provider do módulo não tem teste de boot do Nest.
  - Release 4 da NT 009 (prevista para 2026-12-24) pode trocar o pacote de XSD; revalidar `backend/vendor/xsd-sefin`.
  - Deploy: `backend/vendor/` precisa ir junto do `dist`. Não há Dockerfile do backend neste repositório.
  - `graphify-out/` está sem rastreio (decisão do dono: ignorar ou commitar).
- **Aviso:** as seções 2 a 6 abaixo são anteriores à Fase 2 e estão parcialmente desatualizadas (dizem `develop` sem remoto e param na Tarefa 7b); vale o que está neste bloco.

## 1. Projeto

- **O que é:** sistema de conferência de notas fiscais para escritórios de contabilidade. O contador envia XMLs de notas de saída (NF-e e NFS-e padrão nacional). O sistema recalcula os impostos chamando duas calculadoras da Receita Federal (RTC) e aponta divergências entre o valor informado e o calculado.
- **Para quem:** escritórios de contabilidade (contador e equipe). Multi-tenant por `escritorioId`.
- **Objetivo desta fase:** núcleo de conferência funcionando de ponta a ponta (login, clientes, envio de XML, cálculo, resultado, exportação CSV).
- **Princípio que mais pesa:** o resultado é **simulado, apoio ao contador**. Nunca apresentar como cálculo oficial. Erro de calculadora nunca vira divergência. Dado de um escritório nunca aparece para outro.

## 2. Repositório

- **Caminho local:** `/home/caminhao/coding/praxis./praxis.contab` (era `praxis.contab/app` até 2026-11-30; a pasta foi achatada para a raiz e `backend/` ficou na raiz do repositório). Pesquisa dos repos da Receita: `docs/HANDOFF-pesquisa.md`
- **Remoto:** `origin` configurado em `https://github.com/Jcamihao/praxis.contab.git`. Não foi feito push nesta sessão.
- **Convenção de commit:** prosa em português, primeira linha no formato `tipo: descrição` (`chore:`, `docs:`, `feat:`, `fix:`). Commit termina com a linha `Co-Authored-By` do harness.
- **Estado do git (2026-11-30):** Tarefa 6 (serviço da conferência) já mesclada em `develop` (merge `8f0d6b0`) e a branch apagada. Ver "Onde parou".

### Branch de trabalho

- **Branch atual:** `develop`, sem branch de trabalho aberta. Em 2026-12-23 foram abertas, mergeadas e apagadas `fix/revisao-testes-emissao` (merge `219ed37`) e `fix/confirmacao-cancelamento` (merge `3c23694`).
- **Tipo:** não se aplica
- **Base:** `develop` em `3c23694` (Tarefas 0 a 9 da Fase 2 + revisão final de 2026-12-23)
- **No remoto:** `develop` do remoto em `3c23694` (push 2026-12-23). `master` intocada.
- **Confirmação no início da sessão:** `git branch --show-current` deve dar `develop` (ou a branch da tarefa aberta). Se divergir, avisar antes de qualquer commit.

### Últimos commits relevantes

- Tarefa 6 em `feat/servico-conferencia` (commits, do mais antigo ao mais novo): `241214d` (migration), `6a231cf` e `0905b2b` (fixtures do RLS com `nomeArquivo`), `d1a374c` (comparador e mapeador), `635ec0c` (processador), `cb8d2c4` (serviço, fila e módulo), `3025dee` (teste de reprocessar entre conferências), docs, e os commits de revisão (`9bd4ebf` tipos e tempos de teste, `7411059` escritorioId em toda query, falha de gravação propaga, fila robusta, `50fd148` trava no reprocessar e testes de mutantes).
- Tarefa 5 em `develop` (merge `e421892`): `416a58b` (extração e tipos, com fast-xml-parser 5.11.2), `ee93235` (defesas contra entrada hostil), `5ab4d67` (fixtures hostis com NF-e completa), mais o commit de docs.
- `d26fa21` merge: núcleo `integracao-rtc` (Tarefa 4, em `develop`)

- Commits da Tarefa 3 em `feat/auth-modulos`: `2450331` (auth, CSRF, cookies), `5ac06f1` (módulos e ModuloGuard), `7b9e722` (fronteira entre módulos), mais o commit de docs, e os commits de revisão e correção da Tarefa 3 (testes de segurança de auth, `exp` obrigatório no JWT, 413 `CORPO_GRANDE`, fronteira cobrindo `require`, `import()`, `jest.*` e o atalho `src/`).
- `925e7f3` merge: schema com RLS por escritório e contexto de tenant (Tarefa 2, em `develop`)
- `46a6ce1` merge: esqueleto do back, contrato da API e handoff (base da Tarefa 2, em `develop`)
- `d43f9bd` docs: alinha codigos de erro do contrato ao plano
- `b02484e` chore: esqueleto do backend
- `2a2eb07` chore: postgres local e roles
- `2b2c3b7` merge: dockerfiles das calculadoras (Tarefa 0, infra das calculadoras)

## 3. Stack

- **Node** 20.20.2, **npm** 10.8.2 (instalados na máquina de dev)
- **Auth (Tarefa 3):** `@nestjs/jwt` 11 (HS256 fixado), `@nestjs/throttler` 6 (limite de login), `bcrypt` 6, `cookie-parser`, `class-validator` e `class-transformer`. Faixas copiadas do `praxis.psi/backend/package.json`, exceto `cookie-parser` (o psi parseia cookie à mão).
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
- **Porta 5437 ocupada** por outro projeto (`praxisrh-postgres-1`, não é deste repo): `docker compose up -d` falha com "port is already allocated". Não mexer nesse container. Alternativa usada na Tarefa 6: override em um arquivo fora do repo, com `ports: !override ["127.0.0.1:5438:5432"]`, subir com `docker compose -f docker-compose.yml -f <override> up -d` e apontar `DATABASE_URL` e `DATABASE_URL_OWNER` para a porta 5438. Não commitar o override.
- **Sem integração WSL do Docker (sessão 2026-12-23):** quando `docker` falha com "could not be found in this WSL 2 distro", o Docker Desktop pode estar desligado; ligar por `/mnt/c/Windows/System32/cmd.exe /c start "" "C:\Program Files\Docker\Docker\Docker Desktop.exe"` e usar `docker.exe`. Armadilhas medidas nesta sessão: bind mount de caminho WSL (`\\wsl.localhost\...`) falha ("Invalid argument") — subir o Postgres sem mount e criar as roles com `docker.exe exec ... psql -U postgres -c "<uma instrução por vez>"` (vários `-c` com aspas aninhadas via `sh -c`, `-v ON_ERROR_STOP` com múltiplos `-c`, e `exec -i` com stdin redireionado também falharam); publicar porta com `docker.exe run -p "127.0.0.1:<porta>:5432/tcp"` (a forma sem `/tcp` deu "Invalid argument"); o `docker.exe` desse WSL dá erro intermitente de pipe nomeado — repetir a chamada resolve; a porta publicada fica alcançável de dentro do WSL em `127.0.0.1` (rede espelhada). Subiu descartável em 5447/5448 com o mesmo resultado do receituário antigo.

### Backend

Em `app/backend/`:

```
cp .env.example .env     # o .env é gitignored
npm install
npm run start:dev
```

- Variáveis (só os nomes; valores no `.env.example` são de dev): `DATABASE_URL` (praxis_app, runtime, sujeito a RLS), `DATABASE_URL_OWNER` (praxis_owner, só migrations e preparo de teste), `PORT`, `RTC_REGIME_REGULAR_URL`, `RTC_SIMPLES_NACIONAL_URL`, `JWT_SECRET` (mínimo 32 caracteres), `CORS_ORIGIN` (opcional, padrão `http://localhost:4200`; origem aceita no CSRF), `COOKIE_SECURE` (opcional, `true`/`false`, padrão `false`).
- Cofre de certificados (módulo emissão): `EMISSAO_CHAVE_MESTRA` (base64 de 32 bytes, só no ambiente do runtime). `DATABASE_URL_ADMIN` é uma role com `BYPASSRLS` usada SÓ pelos testes do cofre e pelo comando de rotação da chave mestra (`backend/scripts/rotacionar-chave-mestra.ts`, rodado à mão com `EMISSAO_CHAVE_MESTRA`, `EMISSAO_CHAVE_MESTRA_NOVA` e `--confirmar`; sem a flag só mostra os identificadores das duas chaves). Nenhuma rota nem módulo do app importa esse script. A migration NÃO cria essa role: em produção o dono cria uma role dedicada (`CREATE ROLE ... BYPASSRLS LOGIN`) com `GRANT SELECT, UPDATE ON "EmissaoCertificado"` e a usa só durante a rotação. Nunca configurar `DATABASE_URL_ADMIN` no serviço que roda a API.
- PDF/DANFSe (Tarefa 7): `EMISSAO_DANFSE_URL` (opcional; ausente = baixar PDF responde 503). Em dev: `docker compose up -d danfse` sobe o gerador oficial em `127.0.0.1:8090` (build do `infra/danfse/Dockerfile`, que confere tag e commit no build). Testes HTTP nunca chamam o serviço: o spec substitui o `GERADOR_PDF` por um fake.
- Migrations: `npm run db:migrate` (usa `DATABASE_URL_OWNER` via `directUrl`). Cliente Prisma: `npm run db:generate`.
- Testes de RLS (`src/prisma/rls.spec.ts`): exigem o banco do compose no ar e migrado. Sem banco ou sem as variáveis, FALHAM (nada de skip). Passo a passo no `app/README.md`, seção "Testes de RLS".
- Se faltar ou for inválida, a subida para com mensagem listando **só os nomes** das variáveis com problema.
- Subida na porta `PORT`, ligada em `127.0.0.1`.

### Comandos e verde atual

Medidos em `app/backend` na Tarefa 2 (branch `feat/schema-rls`), com `.env` carregado (`set -a; . ./.env; set +a`):

- `npm run build`, `npm run lint`, `npm run format:check` e `npx tsc --noEmit -p tsconfig.json`: verdes (ver número na seção "Onde parou").
- `npm test` (Tarefa 6, após a revisão): 15 suítes, 406 testes, verde e sem saída de console (com o Postgres no ar e migrado). Testes de auth, módulos, fronteira, RLS e conferência precisam do banco no ar.
- `npm run test:contrato`: teste de contrato `@contrato` contra as calculadoras reais (5 testes, verdes). Fica FORA do `npm test`. Precisa dos containers no ar, em `app/`: `export DOCKER_CONFIG=<dir com config vazia>; docker compose -f infra/docker-compose.calc.yml up -d --no-build` (portas 127.0.0.1:8080 regime e 127.0.0.1:8082 Simples). Sem os containers, falha (sem skip). Ao terminar: `docker compose -f infra/docker-compose.calc.yml down`.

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
- **Módulos previstos:** `integracao-rtc` (existe, Tarefa 4), `conferencia` (existe só o importador de XML, Tarefa 5; o serviço da conferência é a Tarefa 6).

## 6. Onde parou

- **Sessão atual:** API de clientes, conferências, reprocessamento e CSV implementada; build, lint, formatação e 408 testes passaram com PostgreSQL local. Revisão em andamento antes do fechamento. Upload usa arquivos temporários privados e leitura sequencial; queda abrupta pode deixar arquivo órfão em `/tmp`, e o cancelamento da conexão ainda não tem teste automatizado. A Tarefa 7b está parcial: versão 1.7.2 fixada e testada, disjuntor e integração de base implementados. A conferência de NFS-e foi liberada em 2026-12-08: os caminhos dos campos da base foram conferidos contra o XSD oficial (`tiposComplexos_v1.01.xsd`) e a nota de exemplo da Receita (fixture `nfse-oficial-receita.xml`, base 1000,00 menos ISS 50,00 dá 950,00, igual ao `vBC` da nota). Limite: `vCalcDedRedIBSCBS` (locação e serviço médico) não vem da nota e não é enviado; nesses casos a base pode divergir. A 1.7.3 não foi adotada; em ambas as versões o banco gerado retornou 404 na consulta de alíquota federal de 2027.
- **Ambiente:** container PostgreSQL deste projeto iniciado na porta 5437 e duas migrations aplicadas. Calculadora de regime regular 1.7.2 iniciada na porta 8080; endpoint de base validado em dois casos. Não houve ponta a ponta com NFS-e real.
- As referências antigas abaixo a branches não mescladas e à ausência de remoto estão desatualizadas; as Tarefas 0 a 6 já constam em `develop`.

- **Tarefas 0 a 5 em `develop`.**
- **Tarefa 6 (serviço da conferência), branch `feat/servico-conferencia`, não mergeada em `develop`:**
  - `backend/src/conferencia/`: `ConferenciaModule` (registrado no `AppModule`), `ConferenciaService` com `criar(escritorioId, arquivos)` e `reprocessar(escritorioId, conferenciaId, documentoId)`, e `comparar(nota, calculado)`. Porta pública: `backend/src/conferencia/index.ts`. Sem controllers (Tarefa 7).
  - `criar`: até 200 arquivos (413 `LIMITE_ARQUIVOS` antes de gravar). Cada arquivo em transação própria. Rejeitado (`XML_INVALIDO`, `TIPO_NAO_SUPORTADO`, `ARQUIVO_GRANDE`) não guarda conteúdo e a chave é `REJEITADO:` + sha256. Chave repetida vira duplicata descartada (P2002). Devolve o id e calcula em segundo plano, com fila própria de concorrência 3 (`fila.ts`).
  - Processamento: `planejar` e `consolidarItens` (`processador.ts`, puros). Pendências `NOTA_DE_ENTRADA`, `CLIENTE_NAO_CADASTRADO` e `CRT_NAO_SUPORTADO`. Item sem `cst`, `cClassTrib` ou base, ou CRT 1 sem cadastro do Simples, vira `erro` `DADOS_INSUFICIENTES` sem chamar a calculadora. Falha da calculadora (duas tentativas para `RtcIndisponivelError`) vira `falha_temporaria` sem itens, nunca divergência.
  - Comparação em `Decimal` (`comparador.ts`): diferença `>= 0.01` é divergente; sem nota ou valor fora do formato decimal é `simulado`. Diferença do item = a de maior valor absoluto, com sinal (calculado - nota).
  - `reprocessar`: só `falha_temporaria` e `pendente`. 404 `NAO_ENCONTRADO` para outro escritório ou outra conferência, 409 `ESTADO_INVALIDO` nos demais.
  - Migration `20261129120000_servico_conferencia`: Cliente ganha `pIBSSN`, `pCBSSN`, `cAtivSN` (decisão do dono, 2026-11-29: entradas do Simples ficam no cadastro do cliente). Documento: `tipo` e `emitenteCnpj` nulos para rejeitado, `nomeArquivo` obrigatório, `pendencia` com CHECK. RLS, grants e policies da base não mudaram.
  - `docs/contrato-api.md` atualizado (campos do cliente, `nomeArquivo` e `pendencia`, regra de reprocessar).
  - Testes: `comparador.spec.ts`, `processador.spec.ts` (unitários) e `conferencia.service.spec.ts` (Postgres real, `RtcFacade` falsa injetada), 171 testes no módulo (inclui `fila.spec.ts`).
  - Mutantes: 10 do implementador mais cerca de 40 na revisão, todos restaurados (evidência em `task-6-report.md` e `task-6-review.md`, na pasta `.superpowers/sdd/2026-11-18-praxis-contab-nucleo-conferencia/`). Os sobreviventes restantes são equivalentes, com prova no relatório da revisão (filtro `escritorioId` sob RLS FORCE, travas redundantes entre si).
  - Verde: `npm run build`, `npm run lint`, `npm run format:check` e `tsc --noEmit` verdes; `npm test` 15 suítes, 406 testes, sem saída de console.
  - Não verificado: o cálculo real de NFS-e (o `tpDoc` 91 é presumido, ver riscos); a calculadora em containers (o teste foi com `RtcFacade` falsa).
- **Tarefa 5 (importador de XML), branch `feat/importador-xml`, não mergeada em `develop`:**
  - `backend/src/conferencia/importador/`: `extrairDocumento(xml: Buffer)` devolve `DocumentoExtraido` ou lança `XmlRejeitadoError` (`motivo`: `XML_INVALIDO`, `TIPO_NAO_SUPORTADO`, `ARQUIVO_GRANDE`). Função pura, sem Nest, sem Prisma, sem log. Porta de entrada: `backend/src/conferencia/index.ts`.
  - NF-e modelos 55 e 65 (só saída: `tpNF` 0 vira `TIPO_NAO_SUPORTADO`). NFS-e padrão nacional. Mapa de caminhos dos elementos no relatório da tarefa (`app/.superpowers/sdd/2026-11-18-praxis-contab-nucleo-conferencia/task-5-report.md`).
  - Defesas: tamanho antes de qualquer parse; DOCTYPE e ENTITY rejeitados em qualquer ponto (inclusive UTF-16 e BOM); validador de bem formado e raiz única; profundidade máxima 64; decodificação estrita (UTF-8, UTF-16, ISO-8859-1 declarado; outro encoding rejeitado); campo repetido ou com atributo onde se espera texto vira `XML_INVALIDO`; mensagens sem trecho do XML.
  - Valores, CNPJ, NCM, CST e cClassTrib como string (zeros preservados). `numero` do item, UF/município, CRT e tpNF viram number.
  - Dependência nova: `fast-xml-parser` 5.11.2 (escolhida por ser estável e com mais de duas semanas no npm; a 5.12.x saiu há menos de uma semana).
  - Verde: `npm run build`, `npm run lint`, `npm run format:check` verdes; `npm test` com 11 suítes, 280 testes, saída limpa, com o Postgres do compose no ar e migrado. 45 testes novos em `src/conferencia/importador/importador-xml.spec.ts`, com fixtures fictícias em `backend/test/fixtures/xml/`.
  - Mutantes: os 6 do brief rodados e restaurados, todos quebram teste (M1 `>=` no limite, M2 sem guard de DOCTYPE, M3 CRT lido de `ide`, M4 `Number` no dinheiro, M5 `vProd` no lugar de `vBC`, M6 aceitar modelo 57). Evidência no relatório.
  - Presumido, não verificado: layout de NFS-e municipal (fora de escopo); o XML real de um emissor pode trazer variações que os fixtures não cobrem.
- **Tarefa 4 (núcleo `integracao-rtc`), branch `feat/nucleo-integracao-rtc`, mergeada em `develop` (`d26fa21`):**
  - `backend/src/integracao-rtc/`: `RtcFacade` (crt 1 vai para o Simples Nacional, crt 3 para o regime regular), clientes HTTP com `fetch` nativo, retry (3 chamadas, espera 200 ms x tentativa, só em rede, timeout de 10 s e 502/503/504), `AliquotasService` (cache por data, UF e município), `CacheComValidade` (versão da calculadora, 5 min). Sem Prisma e sem persistência.
  - 4xx nunca retenta e vira `RtcContratoError` (só os códigos). Calculadora fora do ar vira `RtcIndisponivelError`. Erro de item vira `ERRO` no item e não derruba o lote.
  - `aliquotasNominais` só a partir de `2027-01-01` (borda testada). No banco atual isso dá 404 na calculadora (ver "Desafios").
  - Testes: `npm test` com 55 novos (83 em `src/integracao-rtc`, servidor HTTP falso em `backend/test/apoio/servidor-rtc-falso.ts`). Contrato real: `backend/test/contrato-rtc.spec.ts`, 5 testes verdes contra os containers, com os valores exatos do golden do regime regular (CBS/IBS dos itens 1 a 3 e REG-011 no item 4).
  - Mutantes: 41 na revisão, incluindo os 5 do brief (retry, ECONNREFUSED, timeout por chamada, espera injetável, TTL da versão, chave do cache de alíquotas, fuso da data, mapeamento das alíquotas, nObj x numero, estado desconhecido, dinheiro como número etc.): todos quebram teste, exceto 1 equivalente (limite por `content-length`, coberto pela checagem do tamanho lido). Evidência em `app/.superpowers/sdd/2026-11-18-praxis-contab-nucleo-conferencia/task-4-review.md`.
  - Data do fato gerador: vale a data de calendário do próprio `dhFatoGerador`, no fuso escrito nele (`2026-12-31T23:30:00-03:00` é 2026-12-31, mesmo sendo 2027-01-01 em UTC). É o que a calculadora faz (`OffsetDateTime.toLocalDate()`), então o núcleo e ela não discordam. Testado nas duas direções.
  - Resposta 200 fora do formato (sem `objetos`, `null`, versão ausente, dinheiro como número JSON, corpo acima de 5 MB) vira `RtcContratoError`, nunca sucesso vazio. Estado de item desconhecido vira `ERRO` com código `ESTADO_INESPERADO`. Entrada inválida (data, uf, município, codigoUf, id, itens) lança `RtcEntradaInvalidaError` sem chamar a calculadora.
  - Contrato `ItemRtc` ganhou três campos opcionais do Simples (`cAtivSN`, `pIBSSN`, `pCBSSN`). O `conferencia` precisa fornecê-los quando crt for 1.
- **Tarefa 3 (auth, CSRF e contratação por módulo), branch `feat/auth-modulos`, não mergeada em `develop`:**
  - Login `POST /auth/login` (e-mail e senha, bcrypt; usuário inexistente gasta o mesmo hash). Cookies `praxis_acesso` (JWT HS256 de 8 h, httpOnly) e `praxis_csrf` (32 bytes em hex, legível pelo JS).
  - `POST /auth/logout` (limpa os cookies) e `GET /auth/me` (dados do usuário e módulos ativos do próprio escritório).
  - Guards globais: `CsrfGuard` (Origin ou Referer igual a `CORS_ORIGIN`, e `X-CSRF-Token` igual ao cookie; login só Origin) e `JwtAuthGuard` (rotas são protegidas por padrão; `@Publico()` em login e `/saude`).
  - Limite de login: 5 tentativas por minuto por IP e e-mail, a 6a responde 429 `RATE_LIMIT`.
  - `@ModuloRequerido('nome')` (decorator que põe metadado e `ModuloGuard`): 403 `MODULO_NAO_CONTRATADO` sem linha ativa. `ModulosService` é o dono de `ModuloContratado`.
  - Erro padrão `{codigo, mensagem}` por `FiltroErros`: sem stack, JSON malformado vira 400 `VALIDACAO`, erro não tratado vira 500 `ERRO_INTERNO` (só o nome da classe vai para o log).
  - Fronteira: `src/comum/fronteiras.ts` (`verificarFronteiras`) e `test/fronteira.spec.ts`, com fixture que prova que a regra pega. Cada pasta de `src/` expõe `index.ts`.
  - `configurarApp` (`src/configurar-app.ts`) é a mesma configuração do `main.ts` e dos testes de integração.
- **Verificado nesta tarefa:**
  - `npm run build`, `npm run lint`, `npm run format:check`: verdes.
  - `npm test`: 7 suítes, 152 testes (após a revisão de segurança da Tarefa 3), saída limpa, com o Postgres do compose no ar e migrado.
  - Os 5 mutantes do brief rodados e restaurados (remover `@ModuloRequerido`, remover `CsrfGuard`, comparação CSRF sempre-true, JWT sem verificar assinatura, import interno de outro módulo). Cada um quebra pelo menos um teste. Evidência no relatório da tarefa.
- **Presumido / não verificado:**
  - Logout não revoga o JWT: um token copiado continua valendo até expirar (8 h).
  - Não há smoke de `main.ts` subindo com HTTP real fora dos testes (`supertest` sobre `AppModule` cobre as rotas, não o `listen`).
  - Tempo de resposta de login inexistente x senha errada só foi tratado pelo hash falso; não há teste de tempo.
- **Estado do ambiente:** banco de dev no compose (`app-postgres-1`) parado ao fim da tarefa (`docker compose down`), volume mantido.

## 7. O que falta

**Prioridade definida pelo dono nesta sessão:** adiar as Tarefas 8, 9 e 10 enquanto as telas são planejadas e iniciar o desenho da Fase 2 (emissão). A Tarefa 7b está concluída: o bloqueio de NFS-e foi removido em 2026-12-08 (commit `ca07dfe`; a base do IBS/CBS vem da calculadora, e NFS-e sem os valores da base recebe `DADOS_INSUFICIENTES`); a validação de classificação (item 4 da 7b) foi feita em 2026-12-09 como aviso (`avisos` no item, códigos `CLASSIFICACAO_INEXISTENTE`, `NBS_INCOMPATIVEL`, `NCM_INCOMPATIVEL`, cache de 6 h, disjuntor próprio), então a Tarefa 7b está concluída; falta apenas rodar o fluxo ponta a ponta com XML real contra a calculadora. A consulta de NBS é fraca (a calculadora devolve `valido:true` para NBS inexistente), por isso só `valido:false` gera aviso. A primeira entrega da Fase 2 será somente NFS-e padrão nacional para MEI e Simples Nacional; no fluxo inicial o cliente fornece o certificado A1 ao escritório, que será guardado criptografado no banco com chave fora dele (decisões do dono em 2026-12-08). O protótipo da open-nfse está documentado em `docs/avaliacao-open-nfse.md`: importação NestJS passou no Node 22.23.3 e falhou no Node 20.20.2 por requisito do undici; npm ci original do fork falhou por lockfile inconsistente; patch do protótipo reproduziu instalação e build em cópia limpa no Node 22, como descrito na avaliação. Build, lint, formatação e 415 testes do backend passaram com Node 22.23.3 e PostgreSQL local; não houve mudança da versão configurada nem teste de contrato RTC nesta verificação. Revisão inicial identificou alertas em três dependências do protótipo (dois altos), cache de chave PEM e log de URL; `npm audit fix` falhou na cópia temporária. Após atualização de fast-xml-parser para 5.12.1 e override de effect 3.22.6 na configuração Prisma, restam três pacotes altos na cadeia Prisma/deepmerge-ts no audit de produção; audit completo também lista 20 moderados de desenvolvimento. O override substitui versão fixada pelo Prisma e traz risco residual; um ensaio isolado com Prisma 7.10.1 compilou e passou 145 testes unitários; sem override effect ainda há três alertas altos. Em ensaio posterior com PostgreSQL isolado, migrations, RLS e 416 testes passaram com Prisma 7.10.1 e override effect, e o audit de produção zerou; o lockfile do ensaio atualizou outras dependências, então a migração ainda não é reproduzível no backend. Ver a avaliação antes de adotar. Build, lint, formatação e 415 testes passaram no Node 22. Ver detalhes em `docs/avaliacao-open-nfse.md`. Adoção depende de correções, revisão de segurança e validação fiscal. A Fase 2 ainda requer outras decisões do dono e spec própria; a implementação não deve depender de concluir as telas antes do planejamento.


Ordem vem do plano (`docs/superpowers/plans/...`, pasta pai).

1. Conferência final da Tarefa 6 pelo agente principal (revisão sonnet já feita, ver `task-6-review.md`). Depois, merge `--no-ff` em `develop` e apagar a branch `feat/servico-conferencia`, conforme o fluxo de git.
2. Tarefa 7: controllers e rotas do contrato (`/conferencias`, `/clientes`, reprocessar), com `@ModuloRequerido('conferencia')`. O serviço já está pronto para ser chamado.
3. (Resolvido) Estado da conferência: `concluida` quando nenhum documento está `processando`; `pendente` e `falha_temporaria` não bloqueiam (senão a UI consulta para sempre). Contrato ajustado. A Tarefa 7 deve mostrar os pendentes e falhas à parte.
4. Tarefa 7b (nova): calculadora 1.7.2, commit fixo, base de IBS/CBS da NFS-e, disjuntor (ver `docs/pesquisa-corvo-nfse.md`). Antes da Tarefa 10.
5. Fase 2, módulo `emissao` (versão própria inspirada no Corvo; decisão do dono em 2026-12-05): só planejada, seção 15 da spec. Falta brainstorming e spec do módulo. Não copiar código do Corvo (AGPL).
6. Dependências externas: decisão do dono sobre o regime `2` (seção 9), sobre o `tpDoc` do Simples em 2026 (ver "Desafios") e sobre o banco do Simples Nacional.

## 8. Desafios e riscos

- **Processo cai no meio do cálculo:** documentos ficam `processando` para sempre e a conferência não fecha. Não há varredura na subida (limite conhecido da v1). Antes de produção, varrer `processando` na subida ou marcar por tempo.
- **Fila em memória:** concorrência 3 por processo. Com mais de uma instância, cada uma processa o que recebeu. Reprocessar pela instância errada funciona, mas não há coordenação entre elas.
- **RLS é a barreira real no banco.** O filtro por `escritorioId` no código é redundante sob FORCE RLS: mutante que tira só ele sobrevive (equivalente). Não remover o filtro mesmo assim (defesa em profundidade).
- **`tpDoc` da NFS-e = `91`:** presumido (TPDF da calculadora do Simples). Não foi conferido contra a calculadora de regime regular nem contra NFS-e real.
- **Item sem `cst`, `cClassTrib` ou base** é gravado com `''` e base `0` (colunas NOT NULL). O erro `DADOS_INSUFICIENTES` explica, mas a base `0` pode enganar quem lê o banco direto. Se o dono preferir `NULL`, é uma migration.
- **Estado da conferência com `pendente`:** decidido (controlador): `pendente` não bloqueia `concluida`. Contrato e código batem.
- **Pool de conexões do Prisma:** a fila usa até 3 conexões ao mesmo tempo (uma transação por vez em cada tarefa). Com o tamanho padrão do pool em máquina pequena (cpus*2+1), sobram poucas para as rotas HTTP; subir `connection_limit` na `DATABASE_URL` antes de produção. Em teste, concorrência 4 chegou a travar a suíte (pool esgotado, não verificado como causa).
- **`Documento` não-rejeitado com `tipo`/`emitenteCnpj` nulos:** a migration só tirou o NOT NULL; nenhum CHECK impede o nulo em documento que não é `rejeitado`. Só o serviço garante. Candidato a CHECK numa migration futura.
- **Falha de gravação de um arquivo no `criar`** (que não seja chave repetida): o erro propaga no fim, depois de enfileirar o que já foi gravado. Reenviar o lote é seguro: o já gravado vira duplicata e é descartado.
- **Erro inesperado ao ler o XML na gravação** conta como `XML_INVALIDO` (decisão: não deixar arquivo sem motivo). Erro inesperado no processamento vira `falha_temporaria`. Só nome da classe do erro vai para o log.
- **Duplicata entre conferências do mesmo escritório:** a mesma chave enviada de novo em outra conferência é descartada em silêncio (exigência do brief). O usuário não vê o aviso; a tela da Tarefa 7 precisa mostrar isso ou aceitar a perda.
- **Entradas do Simples no cadastro:** `POST /clientes` ainda não existe (Tarefa 7). Até lá, o cadastro só entra por SQL de dono (usado nos testes).
- **Módulo sem guard ainda:** `ConferenciaModule` não tem `@ModuloRequerido` porque não há rota. A Tarefa 7 precisa pôr o guard em toda rota nova.
- **`RtcFacade` montada com `validarEnv()`** de `src/env.ts` (arquivo de config na raiz, não outro módulo). Decisão desta tarefa; se o dono preferir, mover a montagem para o `AppModule`.
- **Teste de concorrência** usa uma espera fixa de 20 ms para provar que a 4a chamada não começou. Serve de checagem negativa; se a máquina ficar muito lenta, pode ficar frouxo, mas não falha por isso.

- **Auth stateless:** o JWT não é revogável. Logout só limpa o cookie. Se for preciso revogar na hora (troca de senha, desativar usuário), é preciso checar o banco a cada requisição ou manter lista de revogação.
- **Usuário desativado ainda entra:** o `JwtAuthGuard` não consulta o banco. Hoje não há como desativar usuário (sem DELETE e sem tela), mas isso precisa ser tratado antes de existir.
- **Limite de login em memória:** `@nestjs/throttler` guarda contadores no processo. Com mais de uma instância, o limite vale por instância.
- **Atrás de proxy reverso, configurar `trust proxy`:** o limite de login usa `req.ip`. O Express não confia em `X-Forwarded-For` por padrão (testado: o cabeçalho não burla o limite). Em produção, atrás de nginx ou similar, `req.ip` seria o IP do proxy para todos os clientes: o limite passaria a valer por e-mail para o mundo todo, e qualquer um poderia travar o login de um e-mail alheio com 5 tentativas por minuto. Antes do deploy, ligar `trust proxy` (só com o proxy certo) em `main.ts`.
- **Limite de login só por IP e e-mail:** um IP pode testar muitos e-mails diferentes (password spraying) sem bater no limite de 5 por minuto. Considerar um segundo limite só por IP antes de produção.
- **Custo do bcrypt sem fila:** login é limitado por IP e e-mail, mas um atacante com muitos IPs ainda consegue gastar CPU. Vale um teto de hash simultâneo antes de produção.
- **CORS_ORIGIN tem padrão de dev** (`http://localhost:4200`). Em produção precisa ser definido na env, senão o CSRF aceita a origem errada.
- **CSRF sem vínculo com a sessão:** o token `praxis_csrf` é aleatório mas não assinado nem ligado ao JWT (double submit). A checagem de Origin cobre isso; subdomínio comprometido que consiga gravar cookie derrubaria só a metade do CSRF.
- **Logs:** o filtro de erros loga só o nome da classe. Nenhum log deve trazer e-mail, senha, XML ou CNPJ.

- **Calculadora do simples nacional sem o banco oficial.** O banco é gerado por Flyway no build (mesmo processo do CI do repo), não a cópia oficial do bucket OBS. A variável `DB_DOWNLOAD_URL` não tem valor documentado. Risco: resultados podem divergir do oficial.
- **Regime regular só tem vigência 2026.** Para datas de 2027 a calculadora responde 404 (`aliquota-nao-encontrada`). É falta de dado, não bug do app. O app precisa tratar 404 de negócio sem virar divergência.
- **Portas:** o `application-offline.yml` do simples diz porta 3000, mas a real é 8082 (`application.yml`). Usar 8082.
- **WSL e Docker:** erro de `credsStore` sem `DOCKER_CONFIG` limpo (ver seção 4).
- **Calculadora pode cair:** tratar como `falha_temporaria` (2 tentativas, depois estado final), nunca como divergência.
- **Validação só de presença/formato de env.** Não testa conexão com o banco nem com as calculadoras na subida.
- **Importador: layout NFS-e municipal fora de escopo.** Só o padrão nacional. NFS-e municipal chega como `TIPO_NAO_SUPORTADO`.
- **Importador: fato gerador = data de emissão (suposição).** `dhFatoGerador` vem de `ide/dhEmi` (NF-e) e de `DPS/infDPS/dhEmi` (NFS-e). É suposição: a regra do fato gerador ainda não foi confirmada pelo dono. Mantido como texto com o offset original.
- **Importador: município da NFS-e.** Vem de `infNFSe/cLocIncid`; se ausente, de `infDPS/cLocEmi`. `codigoUf` da NFS-e é derivado dos dois primeiros dígitos do município (a NFS-e não traz código de UF).
- **Importador: NFS-e sem valores de CBS/IBS por item.** `infNFSe/IBSCBS/totCIBS` traz totais da nota, não por item; não é mapeado em `gruposNota` (fica ausente). Decisão para a Tarefa 6.
- **Importador: `baseOrigem: 'vProd'` na NFS-e** significa o valor do serviço (`vServ`), por causa do enum fixado no ruling.
- **Importador: ISO-8859-1 é decodificado como windows-1252** (o `TextDecoder` do WHATWG faz assim). Só muda os bytes 0x80 a 0x9F. Não afeta CNPJ, código nem data.
- **Importador: fixtures não são XSD-completos.** Têm os campos lidos, na ordem do XSD, mas faltam grupos obrigatórios que o parser não lê (ex.: `gIBSUF`, `gIBSMun`). Não validar layout completo com eles.
- **Importador: `fast-xml-parser` com `processEntities: false`.** Texto com `&amp;` chega cru. Hoje nenhum campo extraído é texto livre, então não afeta; se um dia extrair `xNome`, decodificar entidades de forma explícita.

## 9. Decisões abertas do dono

Acrescentadas na Tarefa 6:
- Base e CST ausentes: manter `0` e `''` ou migrar para `NULL`?
- `tpDoc` da NFS-e (`91`): confirmar com a calculadora antes da Tarefa 7.

Acrescentadas na Tarefa 3:
0. Logout com revogação real (lista de revogação ou checagem no banco a cada requisição) ou aceitar o JWT de 8 h? Recomendação: checar a sessão no banco antes de produção.

Não decidir sozinho. Perguntar:

1. Banco do Simples Nacional: aceitar o banco gerado por Flyway (processo do CI do repo) ou obter a URL/cópia oficial do bucket OBS?
2. Regime `2`: o que fazer com o documento (hoje `pendente`, sem regra)?
3. Quando exatamente o estado `simulado` do item acontece?
4. Vigência 2027: aguardar nova versão da calculadora ou aceitar 404 como "sem cálculo"?
5. Confirmar a Tarefa 0 em `develop` (ver seção 6).
6. Decisões da Fase 2 (emissão): ver a lista no fim da seção 15 da spec (escopo NFS-e/NF-e, certificado A1, cofre, `open-nfse`, módulo ou produto separado, termo de responsabilidade).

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

## 9b. Achados do contrato real (Tarefa 4, verificados ao vivo)

- Regime regular: `versao` é obrigatório no corpo (sem ele, 422 `VAL-001`). É a "versão do ROC" (registro da operação), texto livre sem validação de conteúdo, e não a versão da calculadora (essa vem de `GET /versao` e entra em `ResultadoRtc.versao`). O núcleo envia `1.0.0`, o valor do exemplo da documentação da calculadora.
- Regime regular: o endpoint de observabilidade responde 200 mesmo com item em erro (`estadoItem` `INCONSISTENCIA_ENTRADA`, `erros[].code/detail`). Os itens vêm em `objetos[]` com `nObj`, não `numero`. Em 2026 o estado de sucesso vem como `CALCULADO`.
- Regime regular: `memoriaCalculo` fica em cada grupo (`gIBSUF`, `gIBSMun`, `gCBS`), não no topo.
- Regime regular: `impostoSeletivo` enviado com `cClassTrib` 000001 não gerou bloco `IS` na resposta de 2026. O mapeamento `vIs` = `tribCalc.IS.vIS` NÃO foi verificado ao vivo (só tem teste unitário contra resposta falsa que traz o bloco IS; o campo é serializado como string pela calculadora, conforme o código-fonte dela).
- Simples: exige `valorImpostoSeletivo` (`0.00` quando não há IS, senão VSN-003), `pIBSSN` e `pCBSSN` (VSN-004/006) e `tpDoc` (VSN-014). CRT 1 com `tpRegimeIBSCBS` 2 vira 422 VSN-018. Sem `tpRegimeIBSCBS`, CRT 1 calcula.
- Simples: `cAtivSN` ausente, desconhecido ou inadmissível vira `NAO_CALCULADO` sem erro. O núcleo mapeia isso para `ERRO` com código `NAO_CALCULADO`.
- Simples: saída usa `tribCalc.vIBSSN`, `vCBSSN` e `IS.valor`. Não há `memoriaCalculo`.
- Simples: `tpDoc` 55 e 65 só têm vigência a partir de 2027 no banco gerado. Em 2026, o cálculo responde 422 `VSN-015`. Em 2027, tpDoc 91 gera `NAO_CALCULADO`.
- Alíquotas (regime): 2026 responde (uniao 0.9, UF 43 0.1, município 4314902 0.0). Em 2027 responde 404 `aliquota-nao-encontrada`, então o caminho de 2027 com dados reais não funciona neste banco.

## 9c. Desafios novos (Tarefa 4)

- **Alíquotas de 2027 sem fonte:** o núcleo busca as alíquotas nas calculadoras, e elas não existem para 2027 neste banco. Uma operação com fato gerador em 2027 falha com `RtcContratoError` (404) até existir banco com 2027 ou outra fonte de alíquota.
- **Simples em 2026:** o banco gerado não aceita tpDoc 55 nem 65 para 2026. A conferência de 2026 pelo Simples depende do banco.
- **`tpRegimeIBSCBS` no Simples:** omitido para CRT 1. A NT 2026.005 não está no clone. A escolha se apoia nas validações da calculadora (VSN-018) e no teste ao vivo, não no texto da NT.
- **Datas do contrato real:** o golden do regime regular usa 2026 (o banco não tem alíquotas de 2027) e o do Simples usa 2027 (o tpDoc só tem vigência a partir de 2027). Por isso nenhum teste real exercita o caminho de 2027 com `aliquotasNominais`; só o servidor falso cobre.
- **Entradas do Simples não deriváveis do XML:** `cAtivSN`, `pIBSSN` e `pCBSSN` (e o `tpDoc` do Simples) não saem do XML da nota. O `conferencia` precisa de outra fonte (cadastro do cliente/anexo do Simples) antes de usar crt 1; sem `cAtivSN` o item volta `ERRO` `NAO_CALCULADO`.
- **`valorImpostoSeletivo` fixo em `0.00`:** o `ItemRtc` não tem IS. Operação com IS no Simples sai com IS zerado.

