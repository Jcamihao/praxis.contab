# Contrato da API (praxis.contab)

Este arquivo é a fonte única do contrato HTTP. O front usa mock dele e o back implementa exatamente isto. Mudança de contrato: alterar aqui primeiro, no mesmo commit da mudança, e avisar o front.

Status: **proposto**. Implementado até agora: `GET /saude` (Tarefa 1), as rotas de autenticação (Tarefa 3: `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`) e as rotas de emissão da Tarefa 6a (`POST /emissoes`, `GET /emissoes`, `GET /emissoes/:id`, seção "Emissão de NFS-e").

## Convenções

- **Prefixo:** `/api` (mesmo padrão do praxis.psi). **Proposta:** o proxy do front remove o prefixo antes de chegar no back. Exemplo: o navegador chama `/api/conferencias`, o back recebe `/conferencias`. Hoje `main.ts` não tem prefixo global, então as rotas do back são escritas sem `/api`.
- **Formato:** JSON em UTF-8. Datas em ISO 8601 (`2026-11-18T14:30:00.000Z`).
- **Valores monetários:** sempre string decimal (ex.: `"1234.56"`). Nunca número de ponto flutuante.
- **Identificadores:** string opaca. Não expor sequências do banco.
- **Escopo:** todo dado é isolado por `escritorioId` (RLS no banco). O cliente nunca informa `escritorioId` no corpo: ele vem da sessão.

### Autenticação e CSRF

- Login por e-mail e senha. A sessão vai em cookie `praxis_acesso` (httpOnly). Sem 2FA.
- Cookie `praxis_csrf` (legível pelo front) guarda o token CSRF da sessão.
- Toda requisição que altera estado (`POST`, `PUT`, `PATCH`, `DELETE`) precisa de:
  1. header `Origin` (ou `Referer`, quando `Origin` não vem) igual à origem permitida (env `CORS_ORIGIN`, padrão `http://localhost:4200`);
  2. header `X-CSRF-Token` igual ao valor do cookie `praxis_csrf`.
- **Exceção:** `POST /auth/login` exige só o item 1 (ainda não há cookie de CSRF antes do login).
- Os dois cookies valem o mesmo prazo do JWT: 8 horas. `Secure` vem da env `COOKIE_SECURE` (`true`/`false`, padrão `false` em dev).
- Falha de CSRF responde `403 CSRF_INVALIDO` antes de qualquer consulta ao banco.

### Erro padrão

Toda resposta de erro tem o formato:

```json
{ "codigo": "string_estavel", "mensagem": "texto para o usuário em português" }
```

`codigo` é o contrato. `mensagem` pode mudar. O front decide o comportamento pelo `codigo`.

Códigos previstos:

Todos os códigos são `UPPER_SNAKE_CASE`, um estilo só.

| HTTP | codigo | Quando |
|------|--------|--------|
| 400 | `VALIDACAO` | corpo ou parâmetro inválido (também JSON malformado) |
| 401 | `NAO_AUTENTICADO` | sem sessão válida |
| 401 | `CREDENCIAIS_INVALIDAS` | e-mail ou senha errados (mesma mensagem para os dois, sem dizer qual) |
| 403 | `CSRF_INVALIDO` | Origin ou X-CSRF-Token ausente ou diferente |
| 403 | `MODULO_NAO_CONTRATADO` | usuário sem o módulo exigido pela rota |
| 404 | `NAO_ENCONTRADO` | id inexistente ou de outro escritório (mesma resposta: não vaza existência) |
| 409 | `ESTADO_INVALIDO` | ação não permitida no estado atual (ex.: reprocessar documento já calculado) |
| 429 | `RATE_LIMIT` | tentativas demais (login: 5 por minuto por IP e e-mail; a 6a responde 429) |
| 413 | `CORPO_GRANDE` | corpo JSON maior que o limite do servidor (100 kb). Não vale para o envio de arquivos |
| 413 | `LIMITE_ARQUIVOS` | mais de 200 arquivos no envio inteiro. Erro do pedido todo: nenhum arquivo é processado |
| 413 | `ARQUIVO_GRANDE` | certificado (PFX) maior que 512 KB no envio de certificado do cliente |
| 422 | `CERTIFICADO_INVALIDO` | PFX corrompido ou senha errada no certificado do cliente. Nada é gravado |
| 409 | `CERTIFICADO_VENCIDO` | certificado do cliente já vencido. Nada é gravado |
| 422 | `CNPJ_DIFERENTE` | CNPJ do titular do certificado diferente do CNPJ do cliente. Nada é gravado |
| 404 | `CERTIFICADO_NAO_CADASTRADO` | cliente existe, mas não tem certificado cadastrado (`GET`) |
| 503 | `CHAVE_MESTRA_AUSENTE` | ambiente sem `EMISSAO_CHAVE_MESTRA`: não há como guardar certificado (o resto da API segue) |
| 400 | `CHAVE_IDEMPOTENCIA_INVALIDA` | `Idempotency-Key` ausente, vazia ou fora do formato (emissão de NFS-e) |
| 409 | `IDEMPOTENCY_KEY_REUTILIZADA` | mesma `Idempotency-Key` já usada com outro corpo (emissão) |
| 422 | `DPS_INVALIDA` | dados da nota recusados pela validação. Resposta traz `campos` com os **nomes** dos campos inválidos, nunca os valores |
| 422 | `REGIME_NAO_SUPORTADO` | cliente fora do Simples Nacional (CRT diferente de 1). Só CRT 1 emite nesta versão |

Erros de **arquivo** não são HTTP de erro. Arquivo que não serve (XML inválido, tipo fora do escopo, maior que 5 MB) entra na conferência como documento `rejeitado`, com `motivo` (ver abaixo). Erro de **item** e de **documento** também vem como estado dentro da resposta de consulta (ver "Estados").

## Autenticação

### `POST /auth/login`

Corpo:

```json
{ "email": "contador@exemplo.com.br", "senha": "••••••••" }
```

- `204 No Content` com `Set-Cookie` de `praxis_acesso` (httpOnly, SameSite=Lax) e `praxis_csrf` (valor aleatório de 32 bytes em hex, 64 caracteres; legível pelo JS).
- `400 VALIDACAO` se o e-mail for mal formado ou a senha vier vazia.
- `401 CREDENCIAIS_INVALIDAS` (e-mail inexistente e senha errada têm a mesma resposta).
- `429 RATE_LIMIT` na 6a tentativa em 1 minuto (por IP e e-mail).
- Exige só `Origin` (ver exceção acima).

### `POST /auth/logout`

- `204 No Content`. Limpa os dois cookies (expiram no passado).
- Exige sessão (`401 NAO_AUTENTICADO` sem cookie) e CSRF.
- Limite: o JWT é stateless; logout não revoga o token já emitido antes de ele expirar (8 h). Ver HANDOFF.

### `GET /auth/me`

Resposta `200`:

```json
{
  "id": "usr_01",
  "email": "contador@exemplo.com.br",
  "escritorioId": "esc_01",
  "modulos": ["conferencia"]
}
```

- `401 NAO_AUTENTICADO` sem sessão.
- `modulos` lista só os módulos **ativos** do escritório do usuário, em ordem alfabética (ex.: `conferencia`). Quais módulos existem é pendência abaixo.

## Clientes

Cliente é sempre o **emitente** da nota (só notas de saída, cliente = emitente).

### `GET /clientes`

Resposta `200`:

```json
[
  {
    "id": "cli_01",
    "cnpj": "12345678000199",
    "nome": "Padaria Exemplo Ltda",
    "crt": 1,
    "uf": "SP",
    "codigoUf": 35,
    "municipio": 3550308,
    "cAtivSN": "1001",
    "pIBSSN": "0.1000",
    "pCBSSN": "0.9000"
  }
]
```

- `cAtivSN`, `pIBSSN` e `pCBSSN` vêm `null` quando não cadastrados. São exigidos só para cliente com CRT 1 (Simples Nacional), no momento do cálculo. Decisão do dono (2026-11-29): ficam no cadastro do cliente.

### `POST /clientes`

Corpo:

```json
{
  "cnpj": "12345678000199",
  "nome": "Padaria Exemplo Ltda",
  "crt": 1,
  "uf": "SP",
  "codigoUf": 35,
  "municipio": 3550308,
  "cAtivSN": "1001",
  "pIBSSN": "0.1000",
  "pCBSSN": "0.9000"
}
```

- `crt` (1, 2 ou 3), `uf` (sigla com duas letras), `codigoUf` e `municipio` (códigos IBGE) são obrigatórios.
- `cAtivSN` (texto de 1 a 10 caracteres), `pIBSSN` e `pCBSSN` (decimal string) são opcionais no corpo.
- Resposta `201`: o objeto criado, mesmo formato do item da listagem.
- `400 VALIDACAO` se CNPJ não tiver 14 dígitos ou for inválido pelo dígito verificador.
- CNPJ e XML nunca entram em log. Log só traz o id interno.

## Certificado do cliente (módulo `emissao`)

Exige o módulo `emissao` contratado (senão 403 `MODULO_NAO_CONTRATADO`). Cliente de outro escritório ou inexistente: 404 `NAO_ENCONTRADO`.

### `POST /clientes/:clienteId/certificado`

Envio `multipart/form-data`: campo `arquivo` (PFX/P12 A1, até 512 KB) e campo `senha`. Recadastrar substitui o anterior.

Resposta `201` (só o resumo, nunca PFX, senha, chave privada ou envelope):

```json
{ "titular": "EMPRESA LTDA", "validoAte": "2027-12-31T23:59:59.000Z", "impressaoDigital": "hex de 64 caracteres" }
```

### `GET /clientes/:clienteId/certificado`

Resposta `200` com o mesmo resumo. Sem certificado: 404 `CERTIFICADO_NAO_CADASTRADO`.

## Emissão de NFS-e

Exige o módulo `emissao` (senão 403 `MODULO_NAO_CONTRATADO`). O escritório vem sempre do token, nunca do corpo ou da URL. Só notas de saída, emitidas pelo cliente (prestador = cliente).

### `POST /emissoes`

Cabeçalho `Idempotency-Key` obrigatório: de 1 a 128 letras, números, `_` ou `-`. Ausente, vazio ou fora do formato: `400 CHAVE_IDEMPOTENCIA_INVALIDA`.

Corpo:

```json
{
  "clienteId": "cli_01",
  "simples": "MEI",
  "inscricaoMunicipal": "4455",
  "tomador": {
    "documento": "12345678909",
    "nome": "Tomador Exemplo",
    "endereco": { "municipio": 3550308, "cep": "01001000", "logradouro": "Praça da Sé", "numero": "100", "bairro": "Sé" }
  },
  "servico": { "codigoNacional": "010101", "descricao": "Serviço de teste", "valor": "100.00" },
  "competencia": "2026-12-20"
}
```

- `simples`: `MEI` ou `SN`. Campo fora deste contrato (ex.: `escritorioId`, `prestador`) = `400 VALIDACAO`.
- CNPJ e município do prestador vêm do cadastro do cliente. Nunca do corpo.
- `tomador` e `inscricaoMunicipal` são opcionais. `codigoMunicipal` e `nbs` podem ir em `servico`.
- Exige certificado do cliente vigente. Sem certificado ou vencido, a resposta de erro sai **antes** de criar o pedido e nenhum número de DPS é consumido.

Resposta `202 Accepted`:

```json
{ "pedidoId": "ped_01", "estado": "PENDENTE", "reaproveitado": false }
```

**Repetição devolve o mesmo pedido.** Mesma `Idempotency-Key` e mesmo corpo: `202` com o mesmo `pedidoId` e `reaproveitado: true`, sem criar outro pedido nem outro número. Mesma chave com corpo diferente: `409 IDEMPOTENCY_KEY_REUTILIZADA`.

Erros desta rota: `400 VALIDACAO`, `400 CHAVE_IDEMPOTENCIA_INVALIDA`, `403 CSRF_INVALIDO`, `404 NAO_ENCONTRADO` (cliente de outro escritório ou inexistente: mesma resposta), `404 CERTIFICADO_NAO_CADASTRADO`, `409 CERTIFICADO_VENCIDO`, `409 IDEMPOTENCY_KEY_REUTILIZADA`, `413 CORPO_GRANDE`, `422 DPS_INVALIDA`, `422 REGIME_NAO_SUPORTADO`.

### `GET /emissoes/:id`

Resposta `200` (resumo; datas em ISO 8601):

```json
{
  "id": "ped_01",
  "clienteId": "cli_01",
  "estado": "PENDENTE",
  "serie": "1",
  "numeroDps": 1,
  "chaveAcesso": null,
  "motivos": [],
  "criadoEm": "2026-12-20T13:00:00.000Z",
  "atualizadoEm": "2026-12-20T13:00:00.000Z"
}
```

- Nunca traz dados da nota, XML da DPS, CNPJ ou nome do tomador, nem certificado.
- Pedido de outro escritório e pedido inexistente: `404 NAO_ENCONTRADO` com a **mesma** resposta.

### `GET /emissoes?clienteId=&cursor=&limite=`

- `clienteId` opcional: filtra pelo cliente.
- `limite` opcional: padrão `20`, de `1` a `100`. Fora disso (incluindo texto e vazio): `400 VALIDACAO`. Nunca corta em silêncio.
- `cursor` opcional: opaco, vem de `proximoCursor`. Cursor adulterado ou inválido: `400 VALIDACAO`.
- Ordem: mais recente primeiro (criação decrescente, depois id decrescente).

Resposta `200`:

```json
{
  "itens": [ { "id": "ped_01", "clienteId": "cli_01", "estado": "PENDENTE", "serie": "1", "numeroDps": 1, "chaveAcesso": null, "motivos": [], "criadoEm": "2026-12-20T13:00:00.000Z", "atualizadoEm": "2026-12-20T13:00:00.000Z" } ],
  "proximoCursor": null
}
```

`proximoCursor: null` indica a última página. Para a próxima, repita a chamada com `cursor` igual ao `proximoCursor` recebido.

### Estados do pedido (o que cada um quer dizer para o usuário)

| Estado | O que significa para o usuário |
|--------|--------------------------------|
| `PENDENTE` | pedido aceito e na fila. Ainda não foi enviado à Receita |
| `ENVIANDO` | em envio à Receita agora |
| `AUTORIZADA` | nota autorizada. `chaveAcesso` preenchida |
| `REJEITADA` | Receita recusou. `motivos` diz por quê. Não é reenviada sozinha |
| `INCERTA` | não se sabe se a Receita recebeu. O sistema confere antes de qualquer nova tentativa |
| `CANCELANDO` | cancelamento em andamento |
| `CANCELADA` | nota cancelada |

## Conferências

Uma conferência é um envio de notas XML para verificação do cálculo de impostos.

### `POST /conferencias`

Multipart, campo `arquivos[]` (repetível).

- Limites: até **200 arquivos** por envio (`LIMITE_ARQUIVOS`, HTTP 413) e **5 MB** por arquivo (`ARQUIVO_GRANDE`, documento `rejeitado`).
- Tipos aceitos: NF-e e NFS-e padrão nacional, **só notas de saída**. Fora disso: `TIPO_NAO_SUPORTADO`, documento `rejeitado`.
- Resposta `201`:

```json
{ "id": "conf_01" }
```

- `413 LIMITE_ARQUIVOS` é o único erro HTTP do envio. Arquivo individual inválido **não** falha o envio: vira documento com estado `rejeitado` e `motivo`.

### `GET /conferencias`

Lista do escritório, mais recente primeiro.

Resposta `200`:

```json
[
  {
    "id": "conf_01",
    "criadaEm": "2026-11-18T14:30:00.000Z",
    "status": "processando",
    "totais": { "ok": 10, "divergente": 2, "simulado": 1, "erro": 1 }
  }
]
```

- `status` da conferência: `processando` enquanto houver documento em `processando` (calculadora em andamento); `concluida` quando nenhum documento está `processando`. Documento `pendente` ou `falha_temporaria` NÃO bloqueia a conclusão (senão a tela ficaria consultando para sempre): ele espera uma ação do usuário (cadastrar cliente, reprocessar). Reprocessar um documento devolve a conferência a `processando` até ele terminar.

### `GET /conferencias/:id`

Resposta `200`:

```json
{
  "id": "conf_01",
  "criadaEm": "2026-11-18T14:30:00.000Z",
  "status": "concluida",
  "aviso": "cálculo simulado, apoio ao contador",
  "totais": { "ok": 10, "divergente": 2, "simulado": 1, "erro": 1 },
  "documentos": [
    {
      "id": "doc_01",
      "nomeArquivo": "nfe-000123.xml",
      "tipo": "nfe",
      "estado": "calculado",
      "motivo": null,
      "pendencia": null,
      "itens": [
        {
          "id": "item_01",
          "numero": 1,
          "estado": "divergente",
          "valorInformado": "150.00",
          "valorCalculado": "148.20",
          "mensagem": null,
          "avisos": []
        }
      ]
    }
  ]
}
```

- `tipo`: `nfe` ou `nfse`; `null` quando o arquivo foi rejeitado (não foi possível ler o tipo).
- `nomeArquivo`: nome que o usuário enviou. Não entra em log.
- `pendencia` do documento: enum, preenchido quando `pendente`; senão `null`. Valores: `CLIENTE_NAO_CADASTRADO` (CNPJ do emitente sem cliente no escritório), `CRT_NAO_SUPORTADO` (CRT diferente de 1 e 3), `NOTA_DE_ENTRADA` (nota de entrada, `tpNF` 0).
- `aviso` é **fixo** e aparece em toda tela de resultado: `cálculo simulado, apoio ao contador`.
- `motivo` do documento: enum, preenchido quando `rejeitado`; senão `null`. Valores: `XML_INVALIDO`, `TIPO_NAO_SUPORTADO`, `ARQUIVO_GRANDE`. Em `falha_temporaria` o motivo fica `null`.
- `mensagem` do item: preenchida quando `erro` (código da calculadora, ex.: `REG-...` ou `VSN-...`); senão `null`. NFS-e sem os valores da base no XML recebe `DADOS_INSUFICIENTES`.
- `valorCalculado` é `null` quando o item não chegou a ser calculado.
- `avisos` do item: lista de objetos `{ "codigo", "mensagem" }`, vazia quando não há aviso. Aviso de classificação (ver abaixo) **não muda** `estado`, `totais` nem o CSV. Item sem aviso sai com `[]`.

### Avisos de classificação

Validação da classificação do item (`cClassTrib`, NBS e NCM) contra a calculadora na data do fato gerador. Só aviso: o contador decide.

| codigo | Quando | mensagem |
|--------|--------|----------|
| `CLASSIFICACAO_INEXISTENTE` | `cClassTrib` não existe na data do fato gerador | cClassTrib não existe na data do fato gerador |
| `NBS_INCOMPATIVEL` | calculadora responde `valido: false` para o NBS com o cClassTrib | NBS incompatível com o cClassTrib na data do fato gerador |
| `NCM_INCOMPATIVEL` | calculadora responde `valido: false` para o NCM com o cClassTrib | NCM incompatível com o cClassTrib na data do fato gerador |

- Se `CLASSIFICACAO_INEXISTENTE`, NBS e NCM não são consultados.
- Item sem `cClassTrib` e item `DADOS_INSUFICIENTES` não são consultados.
- Falha da consulta (timeout, 5xx, calculadora fora do ar, resposta inesperada) **não gera aviso** e não altera o item nem o documento. Não há erro visível para o usuário.
- Resultado da consulta fica em cache por 6 h; o cache é zerado quando a versão da calculadora muda.
- A validação roda depois do cálculo do documento e não bloqueia o `calculado`.
- NBS: o sinal é fraco (a calculadora aceita alguns NBS inexistentes). Por isso só `valido: false` vira aviso.
- `404 NAO_ENCONTRADO` para id de outro escritório.

### `POST /conferencias/:id/documentos/:docId/reprocessar`

- Só aceita documento em `falha_temporaria` ou `pendente`. Outro estado (inclusive `rejeitado`, que não tem XML guardado, e `calculado`): `409 ESTADO_INVALIDO`.
- Documento de outra conferência ou de outro escritório: `404 NAO_ENCONTRADO`.
- Resposta `202 Accepted`, sem corpo. O front consulta `GET /conferencias/:id` para ver o novo estado.
- Exige CSRF.

### `GET /conferencias/:id/export.csv`

- `200` com `Content-Type: text/csv; charset=utf-8` e `Content-Disposition: attachment`.
- Uma linha por item: `documento;item;ncm_nbs;cst;cclasstrib;base;vcbs_nota;vcbs_calculado;vibs_nota;vibs_calculado;estado;erro`. UTF-8 com BOM, valores decimais com vírgula.
- `404 NAO_ENCONTRADO` para conferência de outro escritório.

## Estados

### Documento

| Estado | Significado |
|--------|-------------|
| `pendente` | não enviado à calculadora: falta cliente, CRT não suportado ou nota de entrada (ver `pendencia`) |
| `processando` | calculadora em andamento |
| `calculado` | todos os itens foram processados (podem ter `erro` individual) |
| `rejeitado` | arquivo fora do escopo ou inválido (`motivo`: `XML_INVALIDO`, `TIPO_NAO_SUPORTADO` ou `ARQUIVO_GRANDE`). Não foi calculado. Não entra na calculadora |
| `falha_temporaria` | calculadora fora do ar depois de 2 tentativas. **Nunca** vira divergência |

### Item

| Estado | Significado |
|--------|-------------|
| `ok` | valor informado igual ao calculado |
| `divergente` | valor informado diferente do calculado |
| `simulado` | cálculo feito, sem comparação conclusiva (regra de negócio a confirmar com o contador) |
| `erro` | a calculadora recusou só este item (`REG-` ou `VSN-`). O lote segue |

## Regras de cálculo (referência para o back)

- Regime `1` (Simples Nacional) → calculadora simples-nacional.
- Regime `3` (Regime Regular) → calculadora regime-regular.
- Regime `2` → documento fica `pendente`. Decisão em aberto do dono.

## Pendências do contrato

1. Regra do estado `simulado` (quando exatamente ocorre).
2. Colunas do CSV de exportação.
3. Campos de item além dos listados acima.
4. (Resolvido na Tarefa 6) `status` da conferência: `concluida` quando nenhum documento está `processando`; `pendente` não bloqueia.
5. Lista final de códigos de erro: `MODULO_NAO_CONTRATADO`, `ESTADO_INVALIDO` e `RATE_LIMIT` são propostos (o primeiro já vale no `ModuloGuard`).
6. Nomes dos módulos em `modulos`.
7. Cálculo pré-emissão (Tarefa 6b): sem decisão do dono, a emissão ainda não calcula impostos antes de enviar.
