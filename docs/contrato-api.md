# Contrato da API (praxis.contab)

Este arquivo é a fonte única do contrato HTTP. O front usa mock dele e o back implementa exatamente isto. Mudança de contrato: alterar aqui primeiro, no mesmo commit da mudança, e avisar o front.

Status: **proposto**. Nenhuma rota de negócio está implementada ainda. Só `GET /saude` existe (Tarefa 1).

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
  1. header `Origin` (ou `Referer`) igual à origem permitida;
  2. header `X-CSRF-Token` igual ao valor do cookie `praxis_csrf`.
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
| 400 | `VALIDACAO` | corpo ou parâmetro inválido |
| 401 | `NAO_AUTENTICADO` | sem sessão válida |
| 401 | `CREDENCIAIS_INVALIDAS` | e-mail ou senha errados (mesma mensagem para os dois, sem dizer qual) |
| 403 | `CSRF_INVALIDO` | Origin ou X-CSRF-Token ausente ou diferente |
| 403 | `MODULO_NAO_CONTRATADO` | usuário sem o módulo exigido pela rota |
| 404 | `NAO_ENCONTRADO` | id inexistente ou de outro escritório (mesma resposta: não vaza existência) |
| 409 | `ESTADO_INVALIDO` | ação não permitida no estado atual (ex.: reprocessar documento já calculado) |
| 413 | `LIMITE_ARQUIVOS` | mais de 200 arquivos no envio inteiro. Erro do pedido todo: nenhum arquivo é processado |

Erros de **arquivo** não são HTTP de erro. Arquivo que não serve (XML inválido, tipo fora do escopo, maior que 5 MB) entra na conferência como documento `rejeitado`, com `motivo` (ver abaixo). Erro de **item** e de **documento** também vem como estado dentro da resposta de consulta (ver "Estados").

## Autenticação

### `POST /auth/login`

Corpo:

```json
{ "email": "contador@exemplo.com.br", "senha": "••••••••" }
```

- `204 No Content` com `Set-Cookie` de `praxis_acesso` (httpOnly) e `praxis_csrf`.
- `401 CREDENCIAIS_INVALIDAS`.

### `POST /auth/logout`

- `204 No Content`. Limpa os dois cookies.
- Exige CSRF.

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
- `modulos` lista os módulos liberados ao usuário (ex.: `conferencia`). Quais módulos existem é pendência abaixo.

## Clientes

Cliente é sempre o **emitente** da nota (só notas de saída, cliente = emitente).

### `GET /clientes`

Resposta `200`:

```json
[{ "id": "cli_01", "cnpj": "12345678000199", "nome": "Padaria Exemplo Ltda" }]
```

### `POST /clientes`

Corpo:

```json
{ "cnpj": "12345678000199", "nome": "Padaria Exemplo Ltda" }
```

- Resposta `201`: o objeto criado, mesmo formato do item da listagem.
- `400 VALIDACAO` se CNPJ não tiver 14 dígitos ou for inválido pelo dígito verificador.
- CNPJ e XML nunca entram em log. Log só traz o id interno.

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

- `status` da conferência: `processando` enquanto houver documento em `pendente` ou `processando`; depois `concluida`.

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
      "itens": [
        {
          "id": "item_01",
          "numero": 1,
          "estado": "divergente",
          "valorInformado": "150.00",
          "valorCalculado": "148.20",
          "mensagem": null
        }
      ]
    }
  ]
}
```

- `tipo`: `nfe` ou `nfse`.
- `aviso` é **fixo** e aparece em toda tela de resultado: `cálculo simulado, apoio ao contador`.
- `motivo` do documento: enum, preenchido quando `rejeitado`; senão `null`. Valores: `XML_INVALIDO`, `TIPO_NAO_SUPORTADO`, `ARQUIVO_GRANDE`. Em `falha_temporaria` o motivo fica `null`.
- `mensagem` do item: preenchida quando `erro` (código da calculadora, ex.: `REG-...` ou `VSN-...`); senão `null`.
- `valorCalculado` é `null` quando o item não chegou a ser calculado.
- `404 NAO_ENCONTRADO` para id de outro escritório.

### `POST /conferencias/:id/documentos/:docId/reprocessar`

- Só aceita documento em `rejeitado` ou `falha_temporaria`. Outro estado: `409 ESTADO_INVALIDO`.
- Resposta `202 Accepted`, sem corpo. O front consulta `GET /conferencias/:id` para ver o novo estado.
- Exige CSRF.

### `GET /conferencias/:id/export.csv`

- `200` com `Content-Type: text/csv; charset=utf-8` e `Content-Disposition: attachment`.
- Uma linha por item. Colunas e ordem serão definidas na tarefa de exportação.
- `404 NAO_ENCONTRADO` para conferência de outro escritório.

## Estados

### Documento

| Estado | Significado |
|--------|-------------|
| `pendente` | recebido, ainda não enviado à calculadora |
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
4. Valores de `status` da conferência (`processando`, `concluida`) e a regra que os define.
5. Lista final de códigos de erro: `MODULO_NAO_CONTRATADO` e `ESTADO_INVALIDO` são propostos.
6. Nomes dos módulos em `modulos`.
