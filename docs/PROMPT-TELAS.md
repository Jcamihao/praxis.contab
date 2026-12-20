# Prompt das telas (praxis.contab)

Prompt de entrada para o Claude Code Design, que vai desenhar e implementar o front depois. O back é feito à parte; este arquivo é a ponte. Fonte: o back já implementado e `docs/contrato-api.md` (o contrato manda; este arquivo só traduz em telas).

**Como manter:** a cada task do back que exija algo no front, atualizar este arquivo no mesmo ciclo da task (seção da tela, linha no changelog no fim). Task só de back, sem efeito no front, não mexe aqui.

Última atualização: 2026-12-20. Back considerado: núcleo de conferência (Tarefas 0 a 7b) e cofre de certificados (emissão, Tarefa 2). Montador e validador da DPS (emissão, Tarefa 3, parte 1) não têm tela própria.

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

### 2.7 Emissão de NFS-e (ainda sem rotas)
- O back de emissão tem hoje só: cofre de certificado, montador da DPS e validador XSD. **Não há rota de emitir, consultar nem cancelar.** Não desenhar essas telas em detalhe ainda; este item vira seção quando as tarefas 4 a 8 do plano `docs/superpowers/plans/2026-12-09-praxis-contab-emissao.md` expuserem rotas.
- Escopo já decidido: só NFS-e padrão nacional, para MEI e Simples Nacional.

## 3. Decisões do dono ainda abertas (afetam as telas)

1. Versão do Angular e design system (a stack já é Angular).
2. Duplicata entre conferências: avisar ou aceitar o descarte silencioso.
3. Regra do estado `simulado` e colunas finais do CSV.
4. Limite de dias para alertar certificado perto de vencer.
5. Tratamento de CRT 2 (hoje `pendente`).

## 4. Changelog deste arquivo

- 2026-12-20: stack do front fixada como Angular.
- 2026-12-20: criação, a partir do contrato e dos controllers existentes (auth, clientes, conferências, certificado).
