# praxis.contab: módulo `emissao` (NFS-e nacional), plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: superpowers:subagent-driven-development. Passos usam checkbox (`- [ ]`). Regras do dono (`~/.claude/CLAUDE.md`): dev com `haiku`, revisão e correção com `sonnet`, um subagente por vez, esforço `medium`, brief e contrato completos (nunca contexto implícito), agente principal revisa tudo no fim. Tarefas **[SEG]** exigem revisor sonnet obrigatório e mutantes.

**Goal:** O escritório emite, consulta, baixa (XML e PDF) e cancela NFS-e padrão nacional para clientes MEI e Simples Nacional, e a nota autorizada alimenta a Conferência.

**Architecture:** Módulo `src/emissao` em arquitetura limpa, com quatro camadas e dependência só para dentro: `dominio` (regras e portas), `aplicacao` (casos de uso), `infra` (Postgres, criptografia, Sefin, gerador de PDF) e `http` (controllers). A composição (injeção das implementações nas portas) fica só em `emissao.module.ts`. Fila e idempotência no Postgres.

**Tech Stack:** NestJS 11, Prisma 6, Jest 30, Postgres 16 com RLS, Node 22.23, gerador oficial de DANFSe da Receita (Go, Docker).

**Spec:** `docs/superpowers/specs/2026-12-09-praxis-contab-emissao-design.md` (aprovada em 2026-12-09). Pesquisa de apoio: `docs/pesquisa-corvo-nfse.md`, `docs/avaliacao-open-nfse.md`.

## Global Constraints

Valem para toda tarefa, além das restrições globais do plano do núcleo (`2026-11-18-praxis-contab-nucleo-conferencia.md`: git flow, RLS `ENABLE`+`FORCE`, XML e CNPJ fora de log, valor monetário em string decimal ou `Decimal`, sem push, commits em prosa com coautoria).

**Qualidade (pedido do dono, 2026-12-09: SOLID, código limpo, arquitetura limpa):**
- Regra da dependência: `dominio` não importa nada de fora de si (nem NestJS, Prisma, `fs` ou `crypto`); `aplicacao` importa só `dominio`; `infra` e `http` importam `dominio` e `aplicacao`; só `emissao.module.ts` conhece as classes concretas. Um teste de camadas (`camadas.spec.ts`, Tarefa 1) falha se alguém violar.
- SOLID: um caso de uso = uma classe com um método `executar(entrada): Promise<saida>` e uma razão para mudar. Portas pequenas e específicas (interface segregada), definidas em `dominio/portas/`, implementadas em `infra/`. Dependências entram pelo construtor, nunca por `new` dentro de caso de uso. Comportamento novo (por exemplo KMS) entra como nova implementação de porta, sem editar caso de uso.
- Erros de regra são tipos de `dominio/erros.ts`, nunca `Error` genérico nem string; `http/` os traduz para o contrato de erro da API.
- Sem `any`. Funções curtas com nome que diz o que fazem; arquivo com mais de uns 200 linhas é sinal para dividir. Sem comentário que repete o código; comentário só explica o porquê.
- Entidades e objetos de valor do domínio (`Cnpj`, `NumeroDps`, `EstadoPedido`, `Dinheiro`) validam no construtor e são imutáveis.

**Regras fiscais e de segurança (da spec):**
- Módulo dono dos próprios dados, `@ModuloRequerido('emissao')`, RLS por escritório, sem chave estrangeira para outros módulos (`clienteId` é UUID simples).
- Primeira entrega: só NFS-e nacional, produção restrita primeiro; NF-e, NFC-e, substituição, manifestação, procuração e telas ficam de fora.
- O número da DPS é reservado uma vez e nunca reutilizado.
- Certificado A1: cifra em envelope (AES-256-GCM por certificado, chave própria cifrada pela chave mestra do ambiente); PFX, senha e chave privada nunca em log, resposta, mensagem de erro nem fila; aberto só durante a operação.
- A transação de tenant (`TenantPrismaService.comEscritorio`) tem timeout de 5 s e proíbe I/O de rede dentro dela: toda chamada à Sefin ou ao gerador de PDF acontece fora da transação, e o estado muda em transações curtas.
- Disjuntor próprio para a Sefin (não compartilhado com o `integracao-rtc`).
- Nenhum certificado real em repositório ou teste. Ensaio real só manual (Tarefa 10).
- Cada tarefa termina com `npx tsc --noEmit`, `npm run lint`, `npm run format:check` e `npx jest` verdes, em Node 22.

## Review Focus

Entradas que a spec implica e nenhuma tarefa óbvia cobriria (cada uma tem teste na tarefa dona):
1. PFX corrompido, senha errada, certificado vencido ou com CNPJ diferente do cliente: erro de domínio claro, nada gravado, senha ausente de qualquer log (Tarefa 2).
2. Mesma `Idempotency-Key` com corpo diferente: conflito (`IDEMPOTENCY_KEY_REUTILIZADA`), nunca devolve o pedido antigo como se fosse o novo (Tarefa 5; escolha do plano, a confirmar com o dono).
3. Processo cai entre enviar à Sefin e gravar a resposta (pedido preso em `ENVIANDO`): ao expirar o bloqueio vira `INCERTA` e consulta antes de reenviar (Tarefa 5).
4. Descrição do serviço com `<`, `&`, aspas ou caracteres de controle, valor zero ou negativo: escapado ou rejeitado, nunca XML malformado nem injeção na DPS (Tarefa 3).
5. Cancelar nota inexistente, já cancelada, ainda não autorizada ou fora do prazo: erro de domínio, sem evento enviado (Tarefa 8).

---

## Estrutura de arquivos

Tudo em `backend/src/emissao/`:

- `dominio/`: `erros.ts`, `valores/` (`cnpj.ts`, `numero-dps.ts`, `dinheiro.ts`), `estado-pedido.ts` (tabela de transições), `pedido.ts`, `certificado.ts`, `portas/` (uma interface por arquivo, ver Tarefa 1).
- `aplicacao/`: `cadastrar-certificado.ts`, `solicitar-emissao.ts`, `processar-pedido.ts`, `consultar-emissao.ts`, `baixar-documento.ts`, `solicitar-cancelamento.ts`.
- `infra/`: `chaves/` (envelope e provedor de chave mestra), `persistencia/` (repositórios Prisma), `certificados/` (leitor de PFX), `dps/` (montador, validador XSD, assinador), `sefin/` (cliente HTTP, classificador de erros, disjuntor), `documentos/` (cliente do gerador de PDF), `worker/` (laço de processamento), `conferencia/` (adaptador da porta de entrega).
- `http/`: `emissoes.controller.ts`, `certificados.controller.ts`, DTOs.
- `emissao.module.ts` (única composição), `index.ts` (interface pública do módulo).
- `camadas.spec.ts`: teste de arquitetura.

---

### Tarefa 0: Fontes oficiais da Sefin nacional [bloqueia as Tarefas 3, 4, 5 e 8]

**Files:** Create: `docs/pesquisa-sefin-nfse.md`

**Interfaces:** Produces: o documento, com uma resposta por item da seção 7 da spec, cada uma marcada `verificado` (com fonte: URL ou caminho de XSD/manual) ou `não verificado`.

- [ ] **Step 1:** Levantar, nas fontes oficiais (portal da NFS-e nacional, manual, XSDs que já estão nos repositórios clonados em `repos/`), e registrar: consulta por identificador da DPS (existe? caminho, parâmetros, resposta); regras de assinatura XMLDSig (algoritmos, o que é assinado, onde fica a assinatura); endereços e regras da produção restrita, mTLS e limite de taxa; layout vigente da DPS e a data de corte da NT 009; formato do evento de cancelamento e prazos; formato do identificador da DPS e da chave de acesso; se o gerador oficial de DANFSe aceita o XML autorizado e como é chamado.
- [ ] **Step 2:** Registrar também a escolha de biblioteca para ler PFX e para validar XML contra XSD, com `npm audit --omit=dev` limpo de alertas altos (a avaliação do `open-nfse` achou alertas em `node-forge` e `undici`); se não houver opção limpa em Node, descrever a alternativa (por exemplo, subprocesso `openssl`/`xmllint`) e o risco.
- [ ] **Step 3:** Revisão do agente principal: cada item sem fonte fica `não verificado` e vira pergunta ao dono, nunca suposição. Commit do documento.

### Tarefa 1: Fundação do módulo, tabelas, chaves e teste de camadas [SEG]

**Files:**
- Create: pastas da estrutura acima; `dominio/erros.ts`; `dominio/portas/provedor-chave-mestra.ts`; `infra/chaves/envelope.ts`; `infra/chaves/chave-mestra-env.ts`; `camadas.spec.ts`; migration `prisma/migrations/20261210120000_emissao_base/migration.sql`.
- Modify: `prisma/schema.prisma`, `src/env.ts`, `src/app.module.ts`.

**Interfaces:**
- Produces: `interface ProvedorChaveMestra { readonly idChave: string; cifrar(dek: Buffer): Promise<Buffer>; decifrar(dekCifrada: Buffer): Promise<Buffer>; }`; `type EnvelopeCifrado = { idChave: string; dekCifrada: Buffer; iv: Buffer; tag: Buffer; dados: Buffer }`; `cifrarEnvelope(provedor, texto: Buffer, aad: string): Promise<EnvelopeCifrado>`; `decifrarEnvelope(provedor, env: EnvelopeCifrado, aad: string): Promise<Buffer>`; `class ChaveMestraEnv implements ProvedorChaveMestra` lendo `EMISSAO_CHAVE_MESTRA` (base64 de 32 bytes).
- Tabelas (Prisma, todas com `escritorioId`, RLS `ENABLE`+`FORCE`, `clienteId` sem FK): `EmissaoCertificado` (id, escritorioId, clienteId, cnpj, titular, validoDe, validoAte, impressaoDigital, idChave, dekCifrada, iv, tag, segredoCifrado `bytea`, criadoEm; único por `escritorioId`+`clienteId`), `EmissaoSequencia` (escritorioId, clienteId, serie, ultimoNumero; chave composta), `EmissaoPedido` (id, escritorioId, clienteId, chaveIdempotencia, hashCorpo, estado, serie, numeroDps, dados `jsonb`, tentativas, proximaTentativaEm, bloqueadoAte, chaveAcesso, motivos `text[]`, criadoEm, atualizadoEm; único por `escritorioId`+`chaveIdempotencia`), `EmissaoDocumento` (id, escritorioId, pedidoId, tipo, conteudo `bytea`, criadoEm).
- `Env.EMISSAO_CHAVE_MESTRA` opcional; ausente, só o uso de certificado falha, com erro que cita o nome da variável e nunca o valor.

- [ ] **Step 1:** Escrever `envelope.spec.ts`: ida e volta devolve o texto original; `aad` diferente falha na decifragem; byte alterado em `dados`, `tag` ou `dekCifrada` falha; dois envelopes do mesmo texto têm `iv` e `dekCifrada` diferentes; chave mestra com tamanho diferente de 32 bytes é rejeitada; mensagens de erro nunca contêm a chave nem o texto. Rodar e ver falhar.
- [ ] **Step 2:** Implementar `envelope.ts` (AES-256-GCM por certificado, `aad` = `escritorioId:clienteId`) e `ChaveMestraEnv`. Rodar e ver passar.
- [ ] **Step 3:** Migration e `schema.prisma` das quatro tabelas, no padrão de `20261118120000_base` (roles `praxis_owner` e `praxis_app`, policies por `escritorioId`, `CHECK` nos estados do pedido). Estender `rls.spec.ts` ou criar `emissao-rls.spec.ts`: escritório A não lê, atualiza nem apaga linha do B em nenhuma das quatro tabelas.
- [ ] **Step 4:** `camadas.spec.ts`: percorre `src/emissao`, lê os imports e falha se `dominio` importar fora de si, ou `aplicacao` importar `infra`, `http`, `@nestjs/*`, `@prisma/*`, `fs` ou `crypto`. O teste precisa se provar: um caso de teste cria um arquivo fictício em memória com violação e espera a falha.
- [ ] **Step 5:** `dominio/erros.ts` com a base `ErroDominio { codigo: string }` e os erros usados nas tarefas seguintes (cada tarefa acrescenta os seus). Validar a variável nova em `env.ts` e em `env.spec.ts`.
- [ ] **Step 6:** Mutantes: remover `aad` da decifragem, remover o `FORCE` do RLS de uma tabela, relaxar o teste de camadas. Cada um precisa fazer um teste falhar. Commit.

### Tarefa 2: Cofre de certificados A1 [SEG]

**Files:**
- Create: `dominio/certificado.ts`, `dominio/portas/{leitor-certificado,repositorio-certificados}.ts`, `aplicacao/cadastrar-certificado.ts`, `infra/certificados/leitor-pfx.ts`, `infra/persistencia/repositorio-certificados-prisma.ts`, `http/certificados.controller.ts`, DTOs, e os specs de cada um.

**Interfaces:**
- Consumes: `cifrarEnvelope`, `decifrarEnvelope`, `ProvedorChaveMestra` (Tarefa 1).
- Produces: `interface LeitorCertificado { ler(pfx: Buffer, senha: string): Promise<DadosCertificado> }` com `DadosCertificado = { cnpjTitular: string; titular: string; validoDe: Date; validoAte: Date; impressaoDigital: string }`; `interface RepositorioCertificados { salvar(escritorioId, clienteId, cert: CertificadoCifrado): Promise<void>; obter(escritorioId, clienteId): Promise<CertificadoCifrado | null> }`; `class CadastrarCertificado { executar(e: { escritorioId: string; clienteId: string; cnpjCliente: string; pfx: Buffer; senha: string }): Promise<{ titular: string; validoAte: Date; impressaoDigital: string }> }`; `interface CofreCertificados { abrir(escritorioId, clienteId): Promise<MaterialCertificado> }` onde `MaterialCertificado = { pfx: Buffer; senha: string; limpar(): void }` (uso interno de `infra`, nunca exposto por rota).
- Erros de domínio: `CertificadoInvalido`, `CertificadoVencido`, `CnpjDoCertificadoDiferente`, `CertificadoNaoCadastrado`.
- Rota: `POST /clientes/:clienteId/certificado` (multipart, mesmo padrão de `upload.interceptor.ts`, arquivo em temporário privado removido ao fim) e `GET /clientes/:clienteId/certificado` devolvendo só `{ titular, validoAte, impressaoDigital }`.

- [ ] **Step 1:** Escrever os specs com PFX autoassinado gerado na hora (helper de teste): cadastro válido grava só envelope cifrado (a coluna não contém o PFX nem a senha em claro, verificado por busca de bytes); vencido, senha errada, arquivo corrompido e CNPJ diferente lançam o erro de domínio e não gravam nada; recadastrar substitui o anterior; `abrir` devolve o PFX original e `limpar()` zera o buffer.
- [ ] **Step 2:** Spec de vazamento: com log capturado, nenhum teste de erro deixa a senha, o PFX em base64 ou o texto do certificado aparecer em log, resposta ou mensagem de exceção. A rota nunca devolve a chave privada.
- [ ] **Step 3:** Implementar `LeitorCertificado` com a biblioteca escolhida na Tarefa 0, o repositório Prisma (usa `TenantPrismaService.comEscritorio`) e o caso de uso, sem I/O de rede dentro da transação.
- [ ] **Step 4:** Controller com `@ModuloRequerido('emissao')`, `escritorioId` do token e 404 para cliente de outro escritório (padrão do `clientes.controller.ts`). Teste de isolamento: certificado do escritório A inacessível ao B (404, e `abrir` do B falha).
- [ ] **Step 5:** Rotação da chave mestra (spec, seção 6): `class RotacionarChaveMestra { executar(e: { de: ProvedorChaveMestra; para: ProvedorChaveMestra }): Promise<{ recifrados: number }> }` recifra só `dekCifrada` e `idChave` de todos os certificados, sem tocar em `segredoCifrado`. Spec: após a rotação, `abrir` devolve o mesmo PFX usando só a chave nova, e a chave antiga deixa de abrir; falha no meio não deixa certificado ilegível (transação por certificado, reexecução segura). Roda como comando administrativo, nunca por rota.
- [ ] **Step 6:** Mutantes: gravar senha fora do envelope, ignorar `validoAte`, ignorar o CNPJ, logar a senha, rotação que recifra `segredoCifrado`. Cada um falha um teste. Commit.

### Tarefa 3: DPS, validação no XSD e assinatura [SEG]

**Files:**
- Create: `dominio/dps.ts`, `dominio/portas/{montador-dps,validador-xsd,assinador-xml}.ts`, `infra/dps/{montador-dps-nacional,validador-xsd-nacional,assinador-xmldsig}.ts`, specs, fixtures em `backend/test/fixtures/emissao/`.

**Interfaces:**
- Consumes: `CofreCertificados` (Tarefa 2) e as regras da Tarefa 0.
- Produces: `type DadosDps = { prestador: { cnpj: string; municipio: number; simples: 'MEI' | 'SN' }; tomador: {...}; servico: { codigoNacional: string; descricao: string; valor: string; nbs?: string }; competencia: string; serie: string; numero: number; ambiente: 'PRODUCAO_RESTRITA' | 'PRODUCAO' }`; `interface MontadorDps { montar(d: DadosDps): string }`; `interface ValidadorXsd { validar(xml: string): void }` (lança `DpsInvalida` com os motivos); `interface AssinadorXml { assinar(xml: string, escritorioId: string, clienteId: string): Promise<string> }`.

- [ ] **Step 1:** Specs do montador contra os exemplos oficiais: DPS mínima de MEI gera o XML esperado (comparação estrutural com fixture derivada do exemplo oficial, citando a fonte); `descricao` com `<`, `&`, aspas e caracteres de controle sai escapada ou é rejeitada (Review Focus 4); valor zero, negativo ou com mais casas que o XSD permite lança `DpsInvalida`; campo obrigatório ausente lança `DpsInvalida` com o nome do campo.
- [ ] **Step 2:** Specs do validador: DPS montada passa no XSD oficial; DPS com campo trocado falha com o motivo.
- [ ] **Step 3:** Specs do assinador com certificado de teste: a assinatura verifica com a chave pública; alterar um byte do XML assinado invalida; o XML assinado segue as regras da Tarefa 0 (algoritmos, elemento assinado, posição); o material do certificado é limpo ao fim, inclusive quando a assinatura falha.
- [ ] **Step 4:** Implementar os três, seguindo apenas o que a Tarefa 0 marcou como `verificado`; ponto `não verificado` bloqueia a tarefa e volta ao dono.
- [ ] **Step 5:** Mutantes: pular o escape, pular a validação XSD, assinar elemento errado. Commit.

### Tarefa 4: Cliente da Sefin [SEG]

**Files:**
- Create: `dominio/portas/cliente-sefin.ts`, `infra/sefin/{cliente-sefin-http,classificador-erros,disjuntor-sefin}.ts`, specs, servidor falso `test/sefin-falsa.ts`.

**Interfaces:**
- Consumes: `CofreCertificados` (canal mTLS), `Disjuntor` no padrão de `integracao-rtc/disjuntor.ts` (reaproveitar o padrão, instância própria).
- Produces: `type ResultadoEnvio = { tipo: 'AUTORIZADA'; chaveAcesso: string; xml: string } | { tipo: 'REJEITADA'; motivos: string[] } | { tipo: 'INCERTA' }`; `interface ClienteSefin { enviarDps(xmlAssinado: string, c: ContextoCertificado): Promise<ResultadoEnvio>; consultarPorDps(idDps: string, c: ContextoCertificado): Promise<{ existe: false } | { existe: true; chaveAcesso: string; xml: string }>; enviarEvento(xmlAssinado: string, c: ContextoCertificado): Promise<ResultadoEvento> }`; `type ContextoCertificado = { escritorioId: string; clienteId: string }`.

- [ ] **Step 1:** Specs contra a Sefin falsa: autorizada → `AUTORIZADA`; recusa fiscal → `REJEITADA` com motivos e sem retentativa; timeout e resposta ilegível → `INCERTA`; 429 respeita a espera informada e não abre o disjuntor; 5xx repetido abre o disjuntor próprio e não afeta o `integracao-rtc`; `consultarPorDps` devolve `existe` conforme a falsa.
- [ ] **Step 2:** Spec de log: o cliente não registra URL completa, corpo, CNPJ nem o certificado.
- [ ] **Step 3:** Implementar com o canal mTLS aberto só durante a chamada e fechado depois (inclusive em erro); sem cache de contexto TLS entre clientes ou escritórios (spec que abre dois clientes em sequência e prova que o segundo não reaproveita o material do primeiro).
- [ ] **Step 4:** Mutantes: tratar timeout como `REJEITADA`, contar 429 no disjuntor, reaproveitar contexto TLS. Commit.

### Tarefa 5: Pedidos, numeração, idempotência e worker [SEG]

**Files:**
- Create: `dominio/{pedido,estado-pedido}.ts`, `dominio/valores/numero-dps.ts`, `dominio/portas/{repositorio-pedidos,gerador-numero-dps,relogio}.ts`, `aplicacao/{solicitar-emissao,processar-pedido}.ts`, `infra/persistencia/{repositorio-pedidos-prisma,gerador-numero-dps-prisma}.ts`, `infra/worker/laco-emissao.ts`, migration `20261210130000_emissao_reivindicar` (função), specs.

**Interfaces:**
- Consumes: Tarefas 3 e 4.
- Produces: `class SolicitarEmissao { executar(e: { escritorioId; clienteId; chaveIdempotencia: string; dados: DadosNota }): Promise<{ pedidoId: string; estado: EstadoPedido; reaproveitado: boolean }> }` (mesma chave e mesmo `hashCorpo` devolve o existente; corpo diferente lança `IdempotencyKeyReutilizada`); `class ProcessarPedido { executar(e: { escritorioId; pedidoId }): Promise<void> }` (um passo da máquina de estados); `interface RepositorioPedidos` com `criarComNumero`, `obter`, `transitar(id, de, para, patch)` (transição condicional, retorna falso se o estado mudou), `reivindicarProximo(agora): Promise<{ escritorioId; pedidoId } | null>`; `interface Relogio { agora(): Date }`.
- Estados e transições em `estado-pedido.ts`: `PENDENTE→ENVIANDO→{AUTORIZADA, REJEITADA, INCERTA}`, `INCERTA→{AUTORIZADA, PENDENTE}`, `AUTORIZADA→CANCELANDO→CANCELADA`; qualquer outra transição lança `TransicaoInvalida`.
- A reivindicação cruza escritórios, então usa uma função SQL `SECURITY DEFINER` (`search_path` fixo, `EXECUTE` só para `praxis_app`, `FOR UPDATE SKIP LOCKED`) que devolve só `escritorioId` e `pedidoId`; todo o trabalho seguinte roda por `comEscritorio`.

- [ ] **Step 1:** Specs de domínio: tabela de transições (cada permitida passa, cada proibida lança); `NumeroDps` rejeita fora da faixa do layout (Tarefa 0).
- [ ] **Step 2:** Specs de `SolicitarEmissao` com Postgres real: duas chamadas com a mesma chave geram um pedido e um número; corpo diferente lança conflito (Review Focus 2); duas chamadas concorrentes com a mesma chave geram um pedido; números consecutivos e sem repetição, inclusive com falha no meio (número queimado não volta).
- [ ] **Step 3:** Specs de `ProcessarPedido` com Sefin falsa: autorizada, rejeitada, timeout → `INCERTA`; de `INCERTA`, consulta: existe → `AUTORIZADA`, não existe → `PENDENTE`; pedido preso em `ENVIANDO` com bloqueio expirado é tratado como `INCERTA` e consulta antes de reenviar, nunca envia direto (Review Focus 3); calculadora fora do ar devolve `PENDENTE` com `proximaTentativaEm` crescente; chamada à Sefin nunca acontece dentro de transação (spec com o repositório instrumentado).
- [ ] **Step 4:** Specs de concorrência: dois workers disputando o mesmo pedido, só um processa (a função de reivindicação); a função não devolve dado de um escritório por contexto de outro.
- [ ] **Step 5:** Implementar domínio, casos de uso, repositórios, função SQL e o laço (`setTimeout` encadeado, intervalo configurável, desligável em teste, parada limpa em `onModuleDestroy`).
- [ ] **Step 6:** Mutantes: reutilizar número após falha, pular a consulta em `INCERTA`, reivindicar sem `SKIP LOCKED`, aceitar corpo diferente. Commit.

### Tarefa 6: API de emitir e consultar, com cálculo pré-emissão [SEG]

**Files:**
- Create: `dominio/portas/{leitor-cliente,calculadora-pre-emissao}.ts`, `aplicacao/consultar-emissao.ts`, `http/emissoes.controller.ts`, DTOs, `infra/conferencia/leitor-cliente-conferencia.ts`, specs.
- Modify: `src/conferencia/index.ts` (expor leitura de cliente), `emissao.module.ts`.

**Interfaces:**
- Consumes: `SolicitarEmissao`, `ProcessarPedido`, `RtcFacade.calcularComBaseNfse` (já existe).
- Produces: `interface LeitorCliente { obter(escritorioId, clienteId): Promise<ClienteParaEmissao | null> }`; `interface CalculadoraPreEmissao { calcular(d: DadosNota, c: ClienteParaEmissao): Promise<ResultadoCalculo> }` implementada em `infra/` sobre o `RtcFacade`; `POST /emissoes` (cabeçalho `Idempotency-Key` obrigatório; 202 com `{ pedidoId, estado }`), `GET /emissoes/:id`, `GET /emissoes` (paginado, por cliente). Erros: 400 sem `Idempotency-Key`, 404 para pedido de outro escritório, 409 `IDEMPOTENCY_KEY_REUTILIZADA`, 422 `DPS_INVALIDA`, 409 `CERTIFICADO_VENCIDO` (bloqueia antes de enfileirar).
- A resposta nunca traz certificado nem XML bruto da DPS; documentos saem só na Tarefa 7.

- [ ] **Step 1:** Specs de controller: sem `Idempotency-Key` → 400; mesma chave duas vezes → 202 e mesmo `pedidoId`; certificado vencido ou ausente → erro antes de criar pedido e sem consumir número; pedido de outro escritório → 404; CSRF e módulo exigidos como nas rotas da conferência.
- [ ] **Dívida da Tarefa 2:** `LeitorCliente` (porta criada na Tarefa 2) hoje é implementado por `infra/persistencia/leitor-cliente-prisma.ts`, que lê a tabela `Cliente` direto pelo Prisma (fura a fronteira com `conferencia`). Nesta tarefa, trocar por `infra/conferencia/leitor-cliente-conferencia.ts` sobre a interface pública de `conferencia`, apagar o adaptador Prisma e manter `CertificadosController` funcionando.
- [ ] **Step 2:** Spec do adaptador de clientes: lê só pela interface pública de `conferencia`, e `camadas.spec.ts` e `verificarFronteiras` continuam verdes.
- [ ] **Step 3:** Implementar rotas, a tradução de `ErroDominio` para status HTTP em um único filtro de `http/`, e o cálculo pré-emissão. Documentar as rotas em `docs/contrato-api.md`.
- [ ] **Step 4:** Mutantes: aceitar pedido sem checar escritório, consumir número antes de validar certificado. Commit.

### Tarefa 7: Documentos (XML e PDF)

**Files:**
- Create: `dominio/portas/{gerador-pdf,repositorio-documentos}.ts`, `aplicacao/baixar-documento.ts`, `infra/documentos/{gerador-pdf-http,repositorio-documentos-prisma}.ts`, `http` (rota de download), `infra/gerador-danfse/Dockerfile`, entrada no compose, specs.

**Interfaces:**
- Produces: `interface GeradorPdf { gerar(xmlAutorizado: string): Promise<Buffer> }`; `class BaixarDocumento { executar(e: { escritorioId; pedidoId; tipo: 'XML' | 'PDF' }): Promise<{ conteudo: Buffer; tipoMime: string; nomeArquivo: string }> }`; `GET /emissoes/:id/xml` e `/pdf`.
- O serviço do gerador segue o padrão das calculadoras: imagem construída a partir de `repos/calculadora-rtc-gerador-danfse` com commit fixo, build falha se o commit mudar, porta só na rede interna; variável `DANFSE_URL` validada em `env.ts`.

- [ ] **Step 1:** Specs: pedido `AUTORIZADA` guarda o XML autorizado e o PDF (gerador falso); falha do gerador não desfaz a autorização (o pedido fica `AUTORIZADA` com PDF pendente e nova tentativa depois); download de pedido não autorizado → 409; de outro escritório → 404; nome de arquivo derivado da chave de acesso, sem entrada do usuário.
- [ ] **Step 2:** Implementar, incluindo o Dockerfile fixado e `infra/SPIKE.md` com como subir e verificar.
- [ ] **Step 3:** Verificação real: subir o gerador e gerar um PDF de um XML oficial de exemplo; registrar o resultado. Commit.

### Tarefa 8: Cancelamento [SEG]

**Files:**
- Create: `aplicacao/solicitar-cancelamento.ts`, parte de `processar-pedido`, `infra/dps/montador-evento-cancelamento.ts`, rota `POST /emissoes/:id/cancelamento`, specs.

**Interfaces:**
- Produces: `class SolicitarCancelamento { executar(e: { escritorioId; pedidoId; chaveIdempotencia: string; motivoCodigo: string; justificativa: string }): Promise<{ estado: EstadoPedido }> }`; erros `PedidoNaoCancelavel` (não autorizado, já cancelado, fora do prazo), com os prazos e códigos de motivo da Tarefa 0.

- [ ] **Step 1:** Specs: autorizada → `CANCELANDO` → `CANCELADA` com Sefin falsa; pedido inexistente, não autorizado, já cancelado ou fora do prazo → erro de domínio sem evento enviado (Review Focus 5); cancelamento repetido com a mesma chave não envia dois eventos; timeout no evento vira `INCERTA` do cancelamento e consulta antes de reenviar; justificativa com caracteres especiais escapada.
- [ ] **Step 2:** Implementar reaproveitando assinatura e cliente das Tarefas 3 e 4 sem duplicar código. Mutantes: pular a checagem de prazo, enviar evento duas vezes. Commit.

### Tarefa 9: Entrega da nota autorizada à Conferência

**Files:**
- Create: `dominio/portas/entrega-conferencia.ts`, `infra/conferencia/entrega-conferencia-adaptador.ts`, specs.
- Modify: `src/conferencia/index.ts`, `processar-pedido`.

**Interfaces:**
- Produces: `interface EntregaConferencia { entregar(e: { escritorioId; clienteId; xmlAutorizado: string }): Promise<void> }`; o adaptador usa a interface pública de `conferencia` e envia o XML pelo mesmo caminho do upload (uma nota por chave de acesso, sem duplicar).

- [ ] **Step 1:** Specs: nota autorizada vira documento da conferência do cliente; entrega repetida não duplica (mesma chave de acesso); falha da conferência não desfaz a autorização (fica pendente de entrega e tenta de novo); `camadas.spec.ts` e fronteiras entre módulos verdes.
- [ ] **Step 2:** Implementar. Commit.

### Tarefa 10: Ensaio em produção restrita e fechamento

- [ ] **Step 1:** Com certificado de teste do dono (nunca em arquivo versionado, nem no chat), emitir uma nota, consultar, baixar XML e PDF e cancelar em produção restrita; registrar o resultado em `docs/pesquisa-sefin-nfse.md`. Sem certificado do dono, a tarefa fica pendente e é dito no handoff.
- [ ] **Step 2:** Revisão final do agente principal: lê todos os diffs, roda `tsc`, lint, formatação e testes em Node 22, `camadas.spec.ts`, e `ponytail-review`; confere os 5 itens do Review Focus e os critérios da seção 1 da spec.
- [ ] **Step 3:** Atualizar `docs/HANDOFF.md`, o `CLAUDE.md` da pasta `praxis.` e a seção 15 da spec; merge `--no-ff` em `develop`, testes na `develop`; sem push nem deploy.

## Ordem de execução e modelos

0 → 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10, um subagente por vez. Dev `haiku`; revisor e corretor `sonnet` em toda tarefa, obrigatório e com mutantes nas **[SEG]** (1 a 6 e 8). Tarefa 0 é pesquisa: `sonnet`, e o agente principal confere as fontes. As tarefas 3, 4, 5 e 8 só começam depois da Tarefa 0 sem itens `não verificado` que as bloqueiem. Se o haiku gerar muito retrabalho em um tipo de tarefa, avisar o dono e propor sonnet.

Branches: uma `feat/emissao-<tarefa>` por tarefa, a partir de `develop`, merge `--no-ff` ao fechar cada uma.

## Pendências do dono que afetam o plano

Hospedagem (onde mora a chave mestra e se há KMS), termo de responsabilidade do escritório, certificado de teste para a Tarefa 10, e Prisma 7 e Node (base onde o módulo é construído).
