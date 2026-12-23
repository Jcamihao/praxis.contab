# Prompt das telas (praxis.contab)

Prompt de entrada para o Claude Code Design, que vai desenhar e implementar o front depois. O back é feito à parte; este arquivo é a ponte. Fonte: o back já implementado e `docs/contrato-api.md` (o contrato manda; este arquivo só traduz em telas).

**Como manter:** a cada task do back que exija algo no front, atualizar este arquivo no mesmo ciclo da task (seção da tela, linha no changelog no fim). Task só de back, sem efeito no front, não mexe aqui.

Última atualização: 2026-12-21. Back considerado: núcleo de conferência (Tarefas 0 a 7b), cofre de certificados (emissão, Tarefa 2) e rotas de emitir e consultar NFS-e (emissão, Tarefa 6a). Montador, validador, assinador, cliente da Sefin e worker não têm tela própria.

## 1. Contexto e regras que valem em toda tela

- **Stack do front: Angular** (decisão do dono, 2026-12-20). Gerar componentes, serviços HTTP e rotas em Angular. A versão exata não foi fixada; o praxis.rh usa Angular 20 como referência.

- Produto: conferência de notas fiscais para **escritórios de contabilidade**. O contador envia XMLs de saída (NF-e e NFS-e padrão nacional); o sistema recalcula IBS/CBS pelas calculadoras da Receita (RTC) e aponta divergências.
- **Aviso fixo em toda tela de resultado:** `cálculo simulado, apoio ao contador`. Nunca apresentar como cálculo oficial.
- Erro ou falha da calculadora **nunca** aparece como divergência. Estados `erro`, `falha_temporaria` e `pendente` têm visual e texto próprios.
- Dinheiro: o back manda string decimal (`"1234.56"`). Formatar para exibição (R$ e vírgula); nunca converter para float para calcular.
- Datas em ISO 8601 UTC; exibir no fuso do usuário.
- CNPJ e conteúdo de XML nunca vão para log do front nem para analytics.
- O front nunca envia `escritorioId`: ele vem da sessão.
- Sessão: cookie httpOnly `praxis_acesso`; token CSRF no cookie legível `praxis_csrf`. Toda requisição `POST/PUT/PATCH/DELETE` leva o header `X-CSRF-Token` com o valor desse cookie, com `credentials: 'include'`. Falha: `403 CSRF_INVALIDO`.
- O proxy do front remove o prefixo `/api` (o navegador chama `/api/conferencias`; o back recebe `/conferencias`).
- Decisão pelo `codigo` do erro (`{ codigo, mensagem }`), nunca pela `mensagem`.
- Módulos: `GET /auth/me` devolve `modulos` ativos (hoje `conferencia`, `emissao`). Esconder do menu o que o escritório não contratou; `403 MODULO_NAO_CONTRATADO` leva à tela de módulo não contratado.
- Público: RH/contador em linguagem simples, sem jargão fiscal sem explicação.
- Acessibilidade: WCAG 2.1 AA, navegação por teclado, estados com texto (não só cor).

## 2. Telas

### 2.1 Login
- Rota do back: `POST /auth/login` (204), depois `GET /auth/me`.
- Campos: e-mail, senha. Mensagem única para credencial errada (`CREDENCIAIS_INVALIDAS`, sem dizer qual campo).
- `429 RATE_LIMIT`: mostrar "muitas tentativas, aguarde um minuto".
- Sessão expirada (`401 NAO_AUTENTICADO` em qualquer chamada, 8 h): voltar ao login preservando a rota.
- Logout: `POST /auth/logout` (204).

### 2.2 Clientes (emitentes das notas)
- `GET /clientes`: tabela com nome, CNPJ (máscara), regime (CRT 1 = Simples Nacional, 3 = Regime Regular), UF, município.
- `POST /clientes`: formulário. Obrigatórios: CNPJ (14 dígitos, dígito verificador; `400 VALIDACAO`), nome, CRT, UF, `codigoUf`, `municipio` (IBGE). Só para CRT 1: `cAtivSN`, `pIBSSN`, `pCBSSN` (mostrar o bloco só quando CRT = 1; sem eles, a nota desse cliente vira `DADOS_INSUFICIENTES`).
- CRT 2 não é suportado: o documento fica `pendente` com `CRT_NAO_SUPORTADO`. Avisar no formulário ao escolher 2.
- **Ainda sem rota no back:** editar e excluir cliente. A tela não deve prometer isso.

### 2.3 Nova conferência (upload)
- `POST /conferencias`, multipart, campo `arquivos[]`. Resposta `201 { id }`, depois ir para a tela de resultado.
- Limites mostrados antes do envio: até 200 arquivos; 5 MB por arquivo. Mais de 200: `413 LIMITE_ARQUIVOS` (nada é processado; pedir para dividir).
- Só notas de **saída** (NF-e 55/65 e NFS-e padrão nacional). Dizer isso na tela.
- Arquivo ruim não derruba o envio: aparece depois como documento `rejeitado`.
- Atenção (limitação conhecida, HANDOFF): a mesma nota enviada de novo em outra conferência é descartada em silêncio. Avisar o usuário na tela ou aceitar a perda (decisão do dono, em aberto).

### 2.4 Lista de conferências
- `GET /conferencias`: mais recente primeiro. Linha: data, `status` (`processando` ou `concluida`), totais `ok / divergente / simulado / erro`.
- Enquanto houver `processando`, consultar de novo (polling a cada poucos segundos, com parada ao concluir ou ao sair da tela).
- As NFS-e emitidas pelo próprio sistema aparecem aqui **automaticamente**: cada nota autorizada chega como uma conferência nova com um único documento (`nfse-<chave>.xml`, já vinculado ao cliente). Não é upload do contador; não criar ação de "enviar para a conferência" — a entrega é do back. Se o contador subir o XML da mesma nota de novo, ele é descartado como duplicata (mesma limitação do item 2.3).

### 2.5 Resultado da conferência
- `GET /conferencias/:id`. Cabeçalho: data, status, totais e o **aviso fixo**.
- Lista de documentos: `nomeArquivo`, `tipo` (`nfe`, `nfse` ou nulo se rejeitado), `estado`.
  - `calculado`: itens expansíveis com número, estado (`ok`, `divergente`, `simulado`, `erro`), `valorInformado`, `valorCalculado` (nulo se não calculou), `mensagem` (quando `erro`) e `avisos`.
  - `pendente`: mostrar a `pendencia` com a ação certa: `CLIENTE_NAO_CADASTRADO` (link para cadastrar cliente, depois reprocessar), `CRT_NAO_SUPORTADO`, `NOTA_DE_ENTRADA` (sem ação).
  - `rejeitado`: mostrar o `motivo` (`XML_INVALIDO`, `TIPO_NAO_SUPORTADO`, `ARQUIVO_GRANDE`) em texto claro. Sem reprocessar.
  - `falha_temporaria`: "calculadora indisponível, tente de novo" com botão **Reprocessar**.
  - `processando`: indicador de andamento.
- Reprocessar: `POST /conferencias/:id/documentos/:docId/reprocessar` → `202` sem corpo; voltar a consultar. Só vale para `falha_temporaria` e `pendente` (outro estado: `409 ESTADO_INVALIDO`).
- `avisos` do item (`CLASSIFICACAO_INEXISTENTE`, `NBS_INCOMPATIVEL`, `NCM_INCOMPATIVEL`): mostrar como aviso discreto no item. **Não** mudam o estado nem os totais. Item sem aviso mostra nada.
- Item `erro` com `DADOS_INSUFICIENTES`: explicar "faltam dados na nota ou no cadastro do cliente".
- Estado `simulado`: regra ainda a confirmar com o contador (pendência 1 do contrato). Texto neutro: "cálculo feito, sem comparação conclusiva".
- Exportar: `GET /conferencias/:id/export.csv` (download; UTF-8 com BOM, separador `;`, decimal com vírgula). Colunas ainda podem mudar (pendência 2 do contrato).
- `404 NAO_ENCONTRADO` (também para conferência de outro escritório): tela "não encontrado".

### 2.6 Certificado do cliente (módulo `emissao`)
- Fica dentro do detalhe do cliente, só se `modulos` inclui `emissao`.
- `GET /clientes/:clienteId/certificado`: `{ titular, validoAte, impressaoDigital }`. `404 CERTIFICADO_NAO_CADASTRADO` = estado "sem certificado".
- `POST /clientes/:clienteId/certificado`: multipart, campo `arquivo` (PFX/P12 A1, até 512 KB) e campo `senha`. `201` com o mesmo resumo. Recadastrar substitui o anterior (confirmar antes).
- Erros por `codigo`: `ARQUIVO_GRANDE` (413), `CERTIFICADO_INVALIDO` (422: arquivo corrompido ou senha errada), `CERTIFICADO_VENCIDO` (409), `CNPJ_DIFERENTE` (422: o certificado não é do CNPJ do cliente), `CHAVE_MESTRA_AUSENTE` (503: ambiente sem configuração; mensagem genérica de indisponibilidade). Em erro, nada é gravado.
- Segurança de tela: campo de senha `type=password`, `autocomplete=off`, limpar o campo e a referência ao arquivo logo após o envio. Nunca guardar senha ou PFX no estado persistente, no storage ou em log. O back nunca devolve PFX, senha nem chave.
- Mostrar a validade e alertar quando faltar pouco para vencer (a regra do limite de dias é decisão de produto, em aberto).

### 2.7 Emissão de NFS-e (módulo `emissao`)
Só aparece se `modulos` inclui `emissao`. Escopo desta primeira entrega: NFS-e padrão nacional, só para clientes **Simples Nacional (CRT 1, incluindo MEI)**. Cliente com outro regime recebe `422 REGIME_NAO_SUPORTADO`: esconder ou desabilitar "Emitir" para ele, com o motivo em texto. Rotas de **baixar XML/PDF e de cancelar já existem** (blocos "Documentos" e "Cancelamento" abaixo); ainda **sem rota** de pré-visualizar IBS/CBS (próxima tarefa); não desenhar essa ação como funcional.

**Lista de emissões** (`GET /emissoes?clienteId=&cursor=&limite=`)
- Mais recente primeiro. Paginação por cursor: botão "carregar mais" usando `proximoCursor` (`null` = última página). `limite` de 1 a 100 (padrão 20). Filtro opcional por cliente.
- Cada linha traz só: `id`, `clienteId`, `estado`, `serie`, `numeroDps`, `chaveAcesso`, `motivos`, `criadoEm`, `atualizadoEm`. **Não vem** nome do cliente, valor, descrição nem tomador: o nome do cliente se obtém cruzando `clienteId` com `GET /clientes`. Valor e descrição ainda não existem na resposta (lacuna conhecida do back; não inventar na tela).
- Enquanto houver emissão em `PENDENTE`, `ENVIANDO`, `INCERTA` ou `CANCELANDO`, reconsultar com intervalo de alguns segundos (parar ao sair da tela ou quando todas terminarem).

**Nova emissão** (`POST /emissoes`, 202)
- Cabeçalho `Idempotency-Key` obrigatório: gerar um identificador único (1 a 128 caracteres: letras, números, `_`, `-`) **por tentativa de emissão** e **reusar o mesmo** se o usuário clicar de novo ou se a rede falhar (a repetição devolve o mesmo pedido, `reaproveitado: true`, sem duplicar nota). Gerar outro só quando o usuário editar o formulário. Mesma chave com formulário diferente dá `409 IDEMPOTENCY_KEY_REUTILIZADA`.
- Campos: cliente (obrigatório, só CRT 1), `simples` `MEI` ou `SN` (o cadastro do cliente não distingue; perguntar), inscrição municipal (opcional), tomador (opcional: documento CPF ou CNPJ, nome, endereço opcional com município IBGE, CEP, logradouro, número, bairro), serviço (código nacional de 6 dígitos, código municipal de 3 dígitos opcional, NBS de 9 dígitos opcional, descrição, valor decimal com ponto e até 2 casas, maior que zero) e competência (data `AAAA-MM-DD`).
- CNPJ e município do prestador vêm do cadastro do cliente: **não** pedir na tela.
- O envio exige certificado A1 do cliente vigente. Sem certificado: `404 CERTIFICADO_NAO_CADASTRADO` (levar para a tela do certificado, 2.6). Vencido: `409 CERTIFICADO_VENCIDO`. Em ambos nada é criado e nenhum número é gasto.
- `422 DPS_INVALIDA` traz `campos` (lista de **nomes** de campo): marcar cada campo no formulário.
- Após 202, ir para o detalhe da emissão.

**Detalhe da emissão** (`GET /emissoes/:id`)
Mostrar o estado em linguagem simples (mapeamento obrigatório):
| Estado | Texto para o usuário | Ação |
|---|---|---|
| `PENDENTE` | "Na fila para envio" | aguardar |
| `ENVIANDO` | "Enviando à Receita" | aguardar |
| `INCERTA` | "Confirmando com a Receita" (não sabemos se a nota saiu; o sistema confere sozinho antes de tentar de novo) | aguardar; **nunca** oferecer "emitir de novo" |
| `AUTORIZADA` | "Nota autorizada" + chave de acesso | copiar chave; baixar XML/PDF (bloco "Documentos"); cancelar (bloco "Cancelamento") |
| `REJEITADA` | "Recusada pela Receita" + `motivos` | corrigir e criar **nova** emissão (nova `Idempotency-Key`); não reenvia sozinha |
| `CANCELANDO` | "Cancelando" (o evento sai em segundos; reconsultar) | aguardar; baixar XML/PDF continua disponível |
| `CANCELADA` | "Cancelada" | baixar XML/PDF continua disponível (o PDF de cancelada sai com o canhoto "CANCELADA") |
- `motivos` são códigos e descrições da Receita: exibir como lista, sem esconder.
- `404 NAO_ENCONTRADO` (inexistente ou de outro escritório, mesma resposta): tela "não encontrado".
- Aviso de produto: a primeira entrega roda na **produção restrita** da Receita (ambiente de testes, sem validade jurídica) até o dono liberar produção; mostrar uma faixa "ambiente de testes" quando a configuração indicar (o back ainda não expõe esse dado; tratar como configuração do front por ora).

**Documentos da emissão** (`GET /emissoes/:id/documentos/xml` e `GET /emissoes/:id/documentos/pdf`)
- Só `xml` e `pdf` em minúsculas; qualquer outro tipo é `404 NAO_ENCONTRADO` (mesma resposta de pedido inexistente ou de outro escritório).
- Disponíveis em `AUTORIZADA` e `CANCELADA`. Nos demais estados: `409 CONFLITO` ("documento indisponível") — esconder os botões nesses estados em vez de mostrar erro.
- Resposta: o binário com `Content-Disposition: attachment` (nome derivado da chave de acesso). Baixar com `fetch` + `blob` mantendo cookie, ou abrir em aba autenticada; não montar o nome no front.
- O PDF é gerado sob demanda na primeira vez: a primeira chamada pode demorar alguns segundos (mostrar "gerando PDF…"). Se o gerador estiver fora: `502 GERACAO_PDF_FALHOU` ou `503 GERADOR_PDF_NAO_CONFIGURADO` — oferecer "tentar de novo"; a nota continua autorizada, nada se perde. O XML nunca depende do gerador.

**Cancelamento da emissão** (`POST /emissoes/:id/cancelamento`, 202 → `{ "estado": "CANCELANDO" }`)
- Só `AUTORIZADA` pode cancelar (demais estados: `409 CONFLITO`; nota já `CANCELADA` ou cancelamento em andamento é a mesma resposta). Confirmar em modal antes de chamar.
- Cabeçalho `Idempotency-Key` obrigatório, mesma regra da emissão: gerar uma chave por tentativa de cancelamento e **reusar** em clique repetido/rede falha (repetição devolve o estado atual, sem preparar dois eventos). Nova tentativa só com chave nova.
- Corpo: `motivoCodigo` (`"1"` erro na emissão, `"2"` serviço não prestado, `"9"` outros — oferecer como opções) e `justificativa` (15 a 255 caracteres, texto livre; o limite aparece no contador da tela). Fora disso: `400 VALIDACAO`.
- 202 não é o cancelamento pronto: o pedido entra em `CANCELANDO` e o worker envia o evento. Voltar ao detalhe e reconsultar até `CANCELADA` ou volta para `AUTORIZADA`.
- Se a Receita rejeitar o evento, o pedido **volta para `AUTORIZADA`** com `motivos` (ex.: `E0822` fora do prazo do município) — a nota continua válida. Mostrar os motivos junto do estado e oferecer novo cancelamento com **nova** `Idempotency-Key` (prazo é regra do município, decidida pela Receita).
- Prazo: o back local hoje **não** bloquea por data (deixa a Receita decidir); não prometer prazo na tela.

## 3. Decisões do dono ainda abertas (afetam as telas)

1. Versão do Angular e design system (a stack já é Angular).
2. Duplicata entre conferências: avisar ou aceitar o descarte silencioso.
3. Regra do estado `simulado` e colunas finais do CSV.
4. Limite de dias para alertar certificado perto de vencer.
5. Tratamento de CRT 2 (hoje `pendente`).
6. Classificação de IBS/CBS (CST e cClassTrib) na emissão: quem informa e em que tela (bloqueia o cálculo pré-emissão, Tarefa 6b).
7. Quando liberar produção (hoje só produção restrita) e como mostrar o ambiente na tela.
8. Prazo de cancelamento por município (hoje a decisão é da Receita; o valor do convênio municipal ainda não foi verificado). Se o back passar a limitar localmente (`EMISSAO_PRAZO_CANCELAMENTO_DIAS`), a tela deve mostrar o prazo.

## 4. Changelog deste arquivo

- 2026-12-22: seção 2.7 ganha o bloco "Cancelamento da emissão" (POST /emissoes/:id/cancelamento — Tarefa 8); estados AUTORIZADA/CANCELANDO/CANCELADA ajustados e decisão aberta 8 (prazo por município).
- 2026-12-22: seção 2.4 ganha a entrega automática da NFS-e autorizada (Tarefa 9): uma conferência por nota, documento único `nfse-<chave>.xml`.
- 2026-12-22: seção 2.7 ganha o bloco "Documentos da emissão" (baixar XML e PDF — Tarefa 7) e as linhas AUTORIZADA/CANCELADA da tabela de estados passam a oferecer o download.
- 2026-12-21: seção 2.7 (emissão de NFS-e) detalhada a partir das rotas da Tarefa 6a: lista com cursor, nova emissão com `Idempotency-Key`, detalhe com mapeamento de estados.
- 2026-12-20: stack do front fixada como Angular.
- 2026-12-20: criação, a partir do contrato e dos controllers existentes (auth, clientes, conferências, certificado).
