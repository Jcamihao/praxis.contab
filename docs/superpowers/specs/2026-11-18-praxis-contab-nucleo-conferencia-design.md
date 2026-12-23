# praxis.contab — Núcleo de integração e módulo Conferência em lote (design v1)

Data: 2026-11-18. Estado: rascunho para revisão do dono. Sem git na pasta `praxis.contab/`, então este arquivo não está commitado.

## 1. Contexto e objetivo

O dono quer uma aplicação para contabilidade da Praxis (`praxis.contab`) cuja principal característica é a integração com as três calculadoras públicas da Receita Federal (Calculadora RTC da Reforma Tributária do Consumo, LC 214/2025), clonadas em `praxis.contab/repos/`:

- `calculadora-rtc-regime-regular` (Java 21, Spring Boot, SQLite somente leitura): calcula CBS, IBS e IS, gera e valida XML, expõe dados abertos.
- `calculadora-rtc-simples-nacional` (Java 21, Spring Boot): calcula CBS e IBS para o Simples Nacional.
- `calculadora-rtc-gerador-danfse` (Go): gera o PDF do DANFSe a partir do XML de uma NFS-e.

Cada calculadora é uma API sem estado. Cliente, histórico e lote são responsabilidade do nosso app.

O dono quer os três usos (conferência em lote, emissão de NFS-e com DANFSe, simulador para a PME). Por tamanho, foram decompostos assim:

1. **Núcleo de integração** e **módulo Conferência em lote**: esta spec (v1).
2. **Módulo NFS-e e DANFSe**: mesmo usuário (escritório), entra depois como módulo. Fora desta spec.
3. **Simulador Simples x regime regular para a PME**: usuário diferente (a empresa), pela regra de nome da Praxis vira produto separado. Fora desta spec.

**Usuário e cliente pagante:** o escritório de contabilidade. **Trabalho único da v1:** conferir, em lote, os tributos CBS/IBS/IS de documentos fiscais dos clientes do escritório usando o cálculo oficial.

## 2. Fora do escopo da v1

- Notas de entrada (cliente como destinatário, crédito de IBS/CBS).
- NFS-e municipal (cada prefeitura tem layout próprio). Só NFS-e padrão nacional.
- Emissão de nota, integração com emissor nacional, módulo NFS-e e DANFSe. **Decisão do dono em 2026-12-05: isso vira a Fase 2, módulo `emissao` (versão própria inspirada no Corvo). Ver seção 15.**
- Simulador para PME.
- Dashboard, gráficos, edição de itens, notificações.
- Cobrança por módulo (fica na plataforma Praxis); na v1 a contratação é uma flag ligada à mão.
- 2FA e SSO.
- Fila externa de mensagens.

## 3. Arquitetura

```
Navegador (Angular)
      | HTTPS
App Praxis (NestJS, monólito modular) --- Postgres
      | HTTP interno, rede Docker
      +-- calc-regime-regular   (Java 21, :8080)
      +-- calc-simples-nacional (Java 21, :8082)
      +-- calc-danfse           (Go, :8080)   (só no futuro módulo NFS-e)
```

Decisão do dono: as calculadoras rodam como serviços em Docker e o app só as chama por HTTP. Atualizar a versão de uma calculadora é trocar a imagem.

Fato verificado: só o `calculadora-rtc-gerador-danfse` tem Dockerfile. Os dois projetos Java não têm, e o regime-regular exige gerar o banco SQLite com Flyway (`./mvnw flyway:migrate -Dflyway.configFiles=./flyway/flyway-pro.conf`) antes de subir. Logo, **nós escrevemos os Dockerfiles** (em `infra/`), com build do JAR, geração do banco e execução. A máquina do dono tem Docker, mas não tem Java nem Go instalados; todo build é feito dentro de container.

As calculadoras ficam apenas na rede interna, nunca expostas à internet. Presunção (lida no ADR012 do simples-nacional, não testada): elas aceitam CORS e não têm autenticação própria.

O resultado das calculadoras vem marcado `CALCULO_SIMULADO`. A Conferência é **apoio ao contador**, não valor fiscal, e toda tela de resultado deve dizer isso.

Os READMEs não citam URL pública, mas `application-offline.yml` dos dois projetos Java aponta para uma instância oficial hospedada: `https://piloto-cbs.tributos.gov.br/servico/calculadora-consumo/api/...` (usada como referência de versão). Não foi verificado se ela aceita uso por terceiros, nem limite ou SLA. A hospedagem própria em Docker continua sendo a decisão do dono.

Achados da leitura do código, que o spike da tarefa 0 precisa confirmar:
- O banco do **simples-nacional não está no repositório** (não há `.sql` nem `.db`). O perfil offline o baixa de `DB_DOWNLOAD_URL`, que não está documentada. Sem essa URL, a imagem do simples-nacional pode não subir. O README manda "usar os scripts do repositório", que não os tem.
- O banco do regime-regular é gerado por Flyway a partir de `flyway/sql/criacao/B0001__sistema_tributario_completo.sql` (presente).
- `aliquotasNominais` é **obrigatório** para operações a partir de 2027-01-01 e **proibido** antes disso (verificado em `ItemOperacaoInput`). As alíquotas de referência vêm de `GET /api/calculadora/dados-abertos/aliquota-uniao?data=`, `aliquota-uf?codigoUf=&data=` e `aliquota-municipio?codigoMunicipio=&data=` (verificado nos controllers, não testado).

## 4. Módulos e contratação (monólito modular)

Direção do dono: todos os apps da Praxis serão modulares; o cliente escolhe na assinatura os módulos que quer, e cada módulo é, no futuro, um microsserviço. Não será microsserviço na v1. A v1 é um processo só, com fronteiras de módulo rígidas para a extração futura não exigir reescrita.

Regras da v1:

1. Um módulo é uma pasta NestJS dona dos próprios dados. Módulo não faz join nem lê tabela de outro; fala só por interface pública ou evento.
2. Módulos da v1: `integracao-rtc` (núcleo, sempre ligado) e `conferencia`. O módulo `emissao` (Fase 2, seção 15) entra depois no mesmo molde.
3. Contratação: tabela `modulo_contratado (escritorio_id, modulo, ativo)` e um guard que barra rota de módulo não contratado. Na v1 a flag é ligada à mão.
4. A Conferência guarda só ids e snapshot do que vem do núcleo, sem foreign key entre módulos, para o banco poder ser separado depois.
5. Um teste automático de fronteira quebra o build se um módulo importar o interior de outro.

Extrair um módulo para microsserviço só quando ele precisar escalar sozinho ou ser vendido sem o resto. O custo real dessa extração não foi medido; depende de as regras 1 e 4 serem seguidas.

**Status:** o dono pediu a direção modular, mas ainda não confirmou explicitamente estas cinco regras. Confirmar na revisão desta spec.

## 5. Núcleo `integracao-rtc`

Um cliente HTTP por calculadora, com timeout, retry (2 tentativas com espera) e tradução dos códigos de erro (`REG-`, `VSN-`) para um formato nosso. Nenhum outro módulo fala direto com uma calculadora. Registra a versão da calculadora (`GET /versao`) junto de cada cálculo.

Contrato real lido do regime-regular: `POST /api/calculadora/observabilidade/regime-geral` recebe `id`, `versao`, `dhFatoGerador`, `municipio`, `uf` e `itens` (NCM ou NBS, CST, cClassTrib, base de cálculo, quantidade, unidade, alíquotas nominais) e devolve, por item, `estadoItem` e `tribCalc` com `memoriaCalculo`. O erro de um item não interrompe os demais.

Contrato do simples-nacional: `POST /api/calculadora/observabilidade/simples-nacional`; o DTO `OperacaoSimplesInput` pede `id`, `versao`, `data`, `tpDoc`, `CRT`, `tpRegimeIBSCBS`, `tpEnteGov` e `itens`. Verificado no código; não testado com dado real.

Observação sobre a documentação dos projetos: o `docs/exemplos.md` do simples-nacional parece ser cópia do regime-regular (mostra o endpoint `/regime-geral`). Presunção, não confirmada.

## 6. Módulo `conferencia`

Fluxo de um XML:

1. **Upload** de vários XMLs. Guarda o original, o hash e a chave de acesso. Chave repetida é descartada.
2. **Leitura:** emitente (CNPJ, CRT), UF, município, data do fato gerador e, por item, NCM/NBS, CST, cClassTrib e base de cálculo.
3. **Cliente:** casa o CNPJ do emitente com um cliente do escritório. Sem cliente, o documento fica `pendente`.
4. **Escolha da calculadora pelo CRT:** 1 vai ao simples-nacional, 3 vai ao regime-regular. O CRT 2 (Simples com excesso de sublimite) está em aberto (seção 14); até decidir, o documento com CRT 2 fica `pendente`.
5. **Cálculo** pelo endpoint de observabilidade.
6. **Comparação** com os grupos IBS/CBS da própria nota, quando ela os traz. Sem esses grupos, o resultado é só simulação, sem divergência.
7. **Persistência** do resultado com a versão da calculadora.
8. **Relatório** por cliente e período: divergências, itens com erro e totais de CBS/IBS, com exportação CSV.

Processamento: o upload cria a conferência e responde na hora; o back processa documento a documento em segundo plano no próprio processo, com concorrência limitada; a tela consulta o status. Sem fila externa.

Tipos aceitos: NF-e e NFS-e padrão nacional. Notas de saída apenas (cliente é o emitente).

## 7. Dados (Postgres)

| Tabela | Guarda |
|---|---|
| `escritorio` | o tenant que paga |
| `modulo_contratado` | módulos ligados por escritório |
| `cliente` | CNPJ, CRT, UF, município, `escritorio_id` |
| `documento` | chave de acesso, tipo, emissão, hash, XML original, status |
| `conferencia` | lote, data, versões das calculadoras, status |
| `conferencia_item` | item, NCM/NBS, CST, cClassTrib, base, valor na nota, valor calculado, diferença, estado, memória de cálculo, código de erro |

Todo dado é isolado por `escritorio_id` com RLS no banco, no padrão já adotado no praxis.psi.

## 8. Frontend MVP (Angular)

Telas: Login; Clientes (lista e cadastro); Nova conferência (envio de vários XMLs); Conferências (lista com status); Detalhe (itens com divergência, erro e memória de cálculo, exportar CSV). Marca Praxis apenas pelos tokens de `marca/styles.css`, sem design system próprio. Sem estado global. Aviso fixo em toda tela de resultado: "cálculo simulado, apoio ao contador". Fora do MVP: dashboard, gráficos, edição, notificações. O dono quer algo simples agora e evoluir depois.

## 9. Erros

| Situação | Resultado |
|---|---|
| XML inválido ou tipo não suportado | documento `rejeitado` com motivo, fora do cálculo |
| Cliente não cadastrado | documento `pendente`; calcula depois do cadastro |
| Calculadora fora do ar ou timeout | 2 tentativas com espera; depois `falha_temporaria` com botão "reprocessar"; nunca vira divergência |
| Erro por item (`REG-`, `VSN-`) | só o item fica `erro`, com código e descrição; os outros seguem |
| Versão da calculadora muda | conferências antigas mantêm a versão; recalcular é ação explícita |

Limites (valores propostos por Claude, a confirmar): até 200 arquivos por envio e 5 MB cada. O corpo do XML e o CNPJ nunca vão para log. Login por e-mail e senha com cookie httpOnly.

## 10. Testes

| Camada | O que cobre |
|---|---|
| Unitário | leitor de XML, escolha pelo CRT, montagem da operação, comparação; fixtures de XML **fictício**, nunca XML real de cliente |
| Contrato | cliente do núcleo contra as calculadoras reais em Docker; os exemplos de `docs/exemplos.md` viram golden files |
| Integração do back | Postgres real; calculadora falsa só para simular queda |
| Segurança | RLS: escritório A nunca lê dado do B; mais mutante (retirar a política e ver o teste quebrar); teste de fronteira entre módulos |
| Ponta a ponta | login, cliente, envio de XMLs, detalhe, CSV: front real, back real, calculadoras reais |

**Trava de versão:** trocar a imagem de uma calculadora só passa com a suíte de contrato verde.

## 11. Critérios de v1 pronta

1. Os Dockerfiles sobem as calculadoras e a suíte de contrato fica verde.
2. Um lote misto (NF-e do Simples, NF-e do regime regular, XML inválido, cliente sem cadastro, item com erro) mostra o status certo em cada documento.
3. O teste de RLS e os mutantes passam.
4. O ponta a ponta roda sem passo manual.
5. Build, lint e testes verdes no back e no front.

## 12. Ordem do plano e execução

0. **Spike dos Dockerfiles** (maior risco: não está verificado que o regime-regular gera o banco e sobe limpo em container; se falhar, a abordagem muda).
1. Núcleo de integração e contrato.
2. Importador de XML.
3. Back da Conferência com RLS e módulos.
4. Front MVP, em paralelo ao item 3 contra um mock do contrato.
5. Integração real e revisão final do agente principal.

Execução com subagentes (regra do dono): dev com haiku, revisão e correção com sonnet, um por vez; contrato em `.superpowers/sdd/<fase>/contrato.md`. Item de segurança (RLS, auth) exige revisor sonnet. Código novo em `praxis.contab/`, repositório próprio com `master` e `develop`; os clones da Receita em `repos/` ficam só de referência.

## 13. Riscos

- Dockerfiles são nossos, não oficiais; se a Receita publicar imagens, trocamos.
- A imagem do simples-nacional depende de um banco com URL de download não documentada; se o spike não a achar, a decisão (usar a instância oficial hospedada ou pedir o banco à Receita) volta ao dono.
- A lei muda; a trava de versão e o registro da versão por cálculo mitigam.
- Resultado simulado: risco de o usuário tratar como valor fiscal; mitigado pelo aviso fixo.
- Layout de NFS-e: só padrão nacional na v1; quantos layouts municipais existem não foi verificado.
- Licença MIT das calculadoras exige manter o aviso de copyright; não foi verificado se os dados abertos têm termo de uso próprio.
- Nome `praxis.contab`: INPI e domínio não checados.

## 14. Decisões abertas do dono

- Confirmar as cinco regras de módulos (seção 4).
- Confirmar os limites de 200 arquivos e 5 MB, e login sem 2FA na v1.
- Onde as calculadoras e o app vão rodar (a hospedagem não foi discutida).
- Formato exato do CSV exportado.
- Como mapear `tpDoc` e `tpRegimeIBSCBS` do simples-nacional a partir do XML (depende de ler a NT 2026.005).
- Tratamento do CRT 2 (Simples com excesso de sublimite) no regime-regular ou no simples-nacional.
- Fase 2 (módulo `emissao`): ver as decisões abertas na seção 15.

## 15. Fase 2: módulo `emissao` (versão própria inspirada no Corvo)

**Decisão do dono (2026-12-05):** o praxis.contab ganha um módulo de emissão de notas fiscais, construído por nós, inspirado no Corvo NFS-e (<https://github.com/corvo-technology/corvo-nfse>). Pesquisa em `docs/pesquisa-corvo-nfse.md`. **Estado (atualizado em 2026-12-23):** spec própria aprovada (`2026-12-09-praxis-contab-emissao-design.md`) e plano executado: Tarefas 0 a 9 prontas em `develop` (cofre A1, DPS 1.02, cliente da Sefin, fila, API, documentos, cancelamento, entrega à Conferência) e revisão final da Fase 2 concluída em 2026-12-23. Falta a Tarefa 10 Step 1 (ensaio em produção restrita com o certificado de teste do dono) e a Tarefa 6b (cálculo pré-emissão de IBS/CBS, bloqueada pela decisão 6 em `docs/PROMPT-TELAS.md`). Detalhes e pendências: `docs/HANDOFF.md`.

**Regra de licença (decisiva):** o Corvo é AGPL-3.0. Não copiamos código nem texto dele. Reescrevemos a partir de fontes oficiais (manual e XSDs da NFS-e nacional, calculadoras da Receita em MIT) e podemos depender do `open-nfse` (MIT), se a avaliação aprovar.

**Objetivo:** o escritório emite notas em nome dos clientes (primeiro NFS-e padrão nacional para MEI e Simples Nacional), calcula IBS/CBS antes de emitir pelo núcleo `integracao-rtc`, guarda XML e PDF, e a nota emitida alimenta a Conferência automaticamente (fecha o ciclo emitir, conferir).

**Módulo e contratação:** pasta própria `src/emissao`, dona dos próprios dados, `@ModuloRequerido('emissao')`, sem foreign key para outros módulos (regras 1, 4 e 5 da seção 4).

**Blocos previstos (a detalhar na spec do módulo, nada disso está decidido):**
1. Certificado digital A1 por cliente, cifrado por escritório [SEG, nível máximo: senha e chave nunca em log nem em resposta].
2. Montagem e assinatura da DPS no layout vigente da nota técnica (NT 009 em transição; troca por data de corte).
3. Cliente da Sefin, produção restrita primeiro; emissão assíncrona com fila, `Idempotency-Key`, consulta antes de reenviar após timeout, limite de taxa do governo [SEG].
4. Cálculo pré-emissão com `integracao-rtc` (inclui `nfse/base-calculo`; ver pesquisa).
5. PDF da NFS-e pelo gerador oficial da Receita (3º repositório, Go), XML guardado, cancelamento por evento.
6. API e telas (emitir, acompanhar, cancelar, baixar).
7. Depois: NF-e (55) e NFC-e (65); a produção exige credenciamento por UF e fica atrás de flag.
8. Integração com a Conferência: nota autorizada vira documento da conferência do cliente.

**Pré-requisitos:** Fase 1 completa (Tarefas 7 a 10) e a Tarefa 7b (calculadora 1.7.2, commit fixo, base de IBS/CBS da NFS-e).

**Riscos:** licença AGPL se alguém copiar código; responsabilidade fiscal de emitir em nome de terceiros; nem todo município está no emissor nacional; layouts mudam por nota técnica; NF-e em produção exige credenciamento; custo e segurança de guardar certificados.

**Decisões abertas do dono (perguntar, não decidir):**
- **Decidido em 2026-12-08:** primeira entrega somente NFS-e padrão nacional para MEI e Simples Nacional; NF-e fica para depois.
- **Decidido em 2026-12-08:** no fluxo inicial, o cliente fornece o certificado digital A1 ao escritório. Procuração eletrônica não foi definida para a primeira entrega.
- **Decidido em 2026-12-08:** guardar o certificado A1 criptografado no banco, com chave de criptografia fora do banco; detalhes de gestão de chaves serão definidos na spec de segurança.
- Depender do `open-nfse` (MIT, instalado por commit do GitHub) ou reescrever só o que precisar?
- O produto fica no contab como módulo, ou separado como `praxis.nfse`? Regra da empresa: mesmo trabalho e mesmo usuário vira módulo.
- Hospedagem e contrato jurídico (termo de responsabilidade do escritório).
