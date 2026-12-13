# Pesquisa: fontes oficiais da Sefin nacional (NFS-e), Tarefa 0

Data da pesquisa: 2026-12-13. Escopo: módulo `emissao` (Fase 2), emissão de NFS-e padrão nacional por MEI e Simples com certificado A1 do cliente. Responde os itens da seção 7 da spec e a escolha de bibliotecas.

## Como ler

- `verificado`: li a fonte citada (URL ou arquivo) e o trecho confere com a resposta.
- `não verificado`: não achei fonte oficial legível, ou a fonte é ambígua. Nada disso pode ser presumido na implementação.
- Fontes oficiais baixadas em 2026-12-13 do portal `https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica` e subpáginas. O código do Corvo (AGPL) não foi usado.
- Limite desta pesquisa: os Swagger das APIs (`sefin.*` e `adn.*`) não puderam ser lidos. Chamado deste computador, `sefin.producaorestrita.nfse.gov.br` e `sefin.nfse.gov.br` devolvem HTTP 403 (página do servidor web) e `adn.producaorestrita.nfse.gov.br` encerra o handshake TLS sem certificado de cliente (`sslv3 alert handshake failure`). Por isso nomes exatos de campos JSON, códigos HTTP e limites de taxa dependem de teste real em produção restrita com um certificado.

## Resumo para decisão

| Item | Estado |
| --- | --- |
| 1. Consulta por identificador da DPS | verificado (caminho e regra de acesso); formato exato da resposta JSON não verificado |
| 2. Assinatura XMLDSig | parcial: o que se assina, onde fica e o certificado exigido estão verificados; os algoritmos vigentes da DPS não estão (fontes oficiais divergem) |
| 3. Produção restrita, mTLS, limite de taxa | endereços e mTLS verificados; versão de layout aceita na restrita ambígua; limite de taxa não verificado |
| 4. Layout vigente e corte da NT 009 | layout 1.02 em produção desde 2026-12-08 verificado; data de desligamento do layout 1.01 não verificada |
| 5. Cancelamento | formato, código e motivos verificados; prazo é por município (parâmetro), valor não verificado |
| 6. Identificador da DPS e chave | verificado |
| 7. Gerador de DANFSe | verificado pela leitura do código; não executado |
| 8. Bibliotecas Node | verificado, com ressalva sobre PFX antigo |

## 1. Consulta por identificador da DPS

Estado: `verificado` (existência, caminho, regra de acesso). Formato JSON da resposta: `não verificado`.

Fonte: Manual dos Contribuintes, API do Emissor Público Nacional v1.0, seção 1.4 "API DPS" (`https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual/manual-contribuintes-emissor-publico-api-snnfse-v1.0-20250317.pdf`).

- Existe. `GET /dps/{id}` "recupera a chave de acesso da NFS-e a partir do identificador do DPS".
- `HEAD /dps/{id}` informa só se a NFS-e foi gerada a partir da DPS, sem devolver a chave. "Atende a qualquer usuário desde que realize a consulta com um certificado digital válido."
- `{id}` é o identificador da DPS (45 posições, ver item 6).
- Regra de sigilo do `GET`: a chave só é informada se o certificado da conexão for de um ator da NFS-e (prestador, tomador ou intermediário). Para emissão pelo próprio prestador isso atende o nosso caso.
- Só consulta DPS enviadas pela Sefin Nacional.
- Uso previsto na spec: após timeout no `POST /nfse`, consultar antes de reenviar. O `HEAD` basta para saber se gerou; o `GET` dá a chave para então buscar o XML em `GET /nfse/{chaveAcesso}`.
- Reforço de idempotência no servidor: a regra E0014 rejeita DPS cujo conjunto município emissor + CNPJ/CPF + série + número "já existe em uma NFS-e gerada a partir de uma DPS enviada anteriormente" (Anexo I v1.02, planilha "RN DPS_NFS-e 1.02", linha 159). Reenvio da mesma DPS após sucesso é rejeitado, nunca duplica.
- Não verificado: corpo e códigos HTTP exatos de `GET`/`HEAD` (Swagger inacessível).

## 2. Regras de assinatura XMLDSig

Estado: parcial.

### 2.1 Verificado: o que se assina, onde fica, quem assina

- A assinatura é sobre o elemento `infDPS`, identificado pelo atributo `Id`; o `URI` do `Reference` é `#` + esse Id. Fonte: Manual Integrado do Sistema Nacional NFS-e v1.00.02, seção de assinatura, "A assinatura do contribuinte na DPS será feita sobre a TAG `<infDPS>` identificada pelo atributo Id [...]" (`https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/leiaute-e-esquemas-antigos/manualintegradosnnfse_v1-00-02-producao.pdf`). Este manual está na seção "leiaute e esquemas antigos" do portal; tratar como referência histórica quando conflitar com o Anexo I atual.
- Posição: `Signature` é filho de `DPS`, depois de `infDPS` (XSD `TCDPS`: sequência `infDPS`, `ds:Signature` com `minOccurs="0"`; arquivo `esquemas-xsd-v1.02-20261208.zip`, `1.02/tiposComplexos_v1.02.xsd` linha 775). Anexo I v1.02 linha 425: no caminho `NFSe/infNFSe/DPS/infDPS/` a `Signature` consta como "Obrigatório quando for enviado para API".
- Atenção ao caminho: o Anexo I lista a assinatura da DPS em `NFSe/infNFSe/DPS/infDPS/Signature`, enquanto o XSD `TCDPS` coloca `Signature` como irmã de `infDPS`, dentro de `DPS`. Conflito entre planilha e XSD: seguir o XSD (que é o que o servidor valida, regra E1235 "Falha no esquema XML") e confirmar em produção restrita. Marcar como `não verificado` até um envio real.
- A `NFSe` gerada pela Sefin leva a própria `Signature` do município emissor (`NFSe/Signature`, Anexo I linha 426 e regra E1638); o emissor não assina a NFS-e, só a DPS.
- Regras do XML enviado (Anexo I, planilha RN_RECEP_DPS): UTF-8 (E1229), sem prefixo de namespace (E1228, ou seja `<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">`, nunca `ds:Signature`), válido contra o XSD (E1235).
- Regras da assinatura (Anexo I, RN DPS, linhas 685 a 689): assinatura válida (E0714); certificado dentro da validade, cadeia, não revogado, LCR acessível (E0715); certificado no padrão: versão 3, não pode ser de AC, KeyUsage com Assinatura Digital e Não Repúdio, extensão CNPJ (OID 2.16.76.1.3.3) ou CPF (2.16.76.1.3.1), raiz ICP-Brasil (E0716); assinatura obrigatória no envio por API (E0717).
- Quem pode assinar (E0717 e seguinte, linha 689): o certificado do emitente da DPS; ou outro com representação válida (mesmo CNPJ base de 8 dígitos, matriz por filial, ou CPF de sócio no caso de MEI, entre outras). Detalhe completo na linha 689 do Anexo I.
- Certificado de transmissão (mTLS), planilha RN_RECEP_DPS: v3, não AC, KeyUsage "Autenticação Cliente", raiz ICP-Brasil, extensão de CNPJ/CPF (E1200, E1203, E1205 a E1209).
- Manual Integrado: certificado A1 ou A3 emitido por AC credenciada na ICP-Brasil; padrão "Enveloped" com `X509Data`; Base64.

### 2.2 Não verificado: algoritmos vigentes da DPS

As fontes oficiais lidas divergem e nenhuma é específica para a DPS no leiaute 1.02:

- Manual Integrado v1.00.02 (histórico): C14N `http://www.w3.org/TR/2001/REC-xml-c14n-20010315`, assinatura `rsa-sha1`, digest `sha1`, duas transformações (enveloped-signature e C14N). Exemplo do manual usa exatamente esses URIs.
- Fixture de teste da Receita (repositório `repos/calculadora-rtc-regime-regular`, `src/test/resources/xml/nfse/valido/nota/nfse_valido_com_IBSCBS.xml`, trecho de `Signature` de uma NFS-e já gerada, com `SignatureValue` fictício): C14N `xml-exc-c14n#WithComments`, `rsa-sha256`, digest `sha256`, transforms enveloped-signature e exc-c14n. É NFS-e (assinatura do município), não DPS.
- O XSD `xmldsig-core-schema.xsd` do pacote só define a estrutura (não fixa algoritmos).
- Sem o Swagger nem o manual atual com a seção de assinatura, não há fonte que diga qual combinação a Sefin aceita hoje. O exemplo SHA-1 é de 2022 a 2025 e está marcado como antigo.

Ação: antes da Tarefa 4 (assinador), pedir ao dono a decisão de testar em produção restrita as duas combinações (SHA-256 e SHA-1), começando por SHA-256 com C14N 2001 (`xml-c14n-20010315`). A biblioteca escolhida (item 8) suporta as duas.

## 3. Endereços e regras da produção restrita

Estado: endereços e mTLS `verificado`; versão aceita na restrita ambígua; limite de taxa `não verificado`.

Fonte: `https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/apis-prod-restrita-e-producao` (atualizada em 2026-12-08).

| Sistema | Produção restrita | Produção |
| --- | --- | --- |
| Sefin Nacional, Ambiente 1 (v1.01) | `https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional/docs/index` | `https://sefin.nfse.gov.br/SefinNacional/docs/index` |
| Sefin Nacional, Ambiente 2 (v1.02, Releases 1, 2 e 3) | sem linha na tabela ("—") | `https://sefin.nfse.gov.br/v2/docs/index` |
| ADN contribuintes, Ambiente 1 (v1.01) | `https://adn.producaorestrita.nfse.gov.br/contribuintes/docs/index.html` | `https://adn.nfse.gov.br/contribuintes/docs/index.html` |
| ADN contribuintes, Ambiente 2 (v1.02) | sem linha na tabela | `https://adn.nfse.gov.br/v2/docs/index.html` |
| Parâmetros municipais | `https://adn.producaorestrita.nfse.gov.br/parametrizacao/docs/index.html` | `https://adn.nfse.gov.br/parametrizacao/docs/index.html` |

Os endereços acima são das páginas de documentação (Swagger). A URL base da API é derivada delas: não verificado se é exatamente o prefixo sem `/docs/index`; confirmar no Swagger com certificado.

- Rotas (manual do Emissor Público Nacional v1.0): `POST /nfse` (geração síncrona), `GET /nfse/{chaveAcesso}`, `GET`/`HEAD /dps/{id}`, `POST /nfse/{chaveAcesso}/eventos`, `GET /nfse/{chaveAcesso}/eventos[...]`, `GET /parametros_municipais/{codigoMunicipio}/convenio` e variantes. Verificado.
- Produção restrita: "uma cópia do ambiente de produção, sem validade jurídica" (portal; o campo `tpAmb` da DPS é 1 produção e 2 homologação, e a regra E0006 rejeita DPS cujo `tpAmb` diverge do ambiente de recebimento). Verificado.
- mTLS: Manual Integrado seção 6.1.2: TLS "com autenticação mútua", certificado digital do cliente. Anexo I, RN_RECEP_DPS: certificado de transmissão com KeyUsage "Autenticação Cliente". Observação direta: `adn.producaorestrita.nfse.gov.br` derruba o handshake sem certificado de cliente. Verificado.
- Mensagens em JSON; o XML trafega compactado em GZip e codificado em Base64 (Manual Integrado, seção de comunicação: "trafegados nas mensagens de requisição e resposta deverão ser compactados no padrão GZip com representação base64binary"). Nomes dos campos JSON: `não verificado`.
- Ambiguidade importante: a tabela mostra a produção restrita só com "Ambiente 1 · v1.01", mas o portal publica o mesmo pacote de XSD 1.02 para produção restrita e produção (`esquemas-xsd-producao-restrita-20261208.zip` e `esquemas-xsd-v1.02-20261208.zip` têm o mesmo conteúdo, `cmp` idêntico) e o cronograma da NT 009 dá Releases 1, 2 e 3 como implantadas na restrita (2026-10-20, 2026-11-24, 2026-12-07). `não verificado` qual versão de leiaute a Sefin da produção restrita aceita hoje e por qual endereço. Perguntar ao dono / testar com certificado.
- Limite de taxa: nenhuma menção em nenhum manual, planilha ou página lidos (busca por "limite", "taxa", "429", "throttle"). `não verificado`. Tratar como desconhecido: implementar retry com backoff e concorrência baixa por certificado, e medir em produção restrita.
- Certificado de teste na restrita: não verificado se aceita certificado ICP-Brasil de teste ou exige certificado real. A regra de raiz ICP-Brasil (E1208) sugere que só certificado real passa. Perguntar ao dono se há certificado A1 de teste.

## 4. Layout vigente da DPS e corte da NT 009

Estado: layout vigente `verificado`; data de desligamento do leiaute anterior `não verificado`.

Fontes: `https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/atualizacoes-e-implantacoes` (atualizada 2026-12-08), `.../atualizacoes-e-implantacoes/cronograma-das-releases-da-nota-tecnica-009` (atualizada 2026-12-09), NT 009 v1.02 de 2026-10-23, `.../documentacao-atual/esquemas-xsd-v1.02-20261208.zip`.

- Em 2026-12-08 entraram em produção as Releases 1, 2 e 3 da NT 009 (tabela de implantações). Leiaute da DPS vigente: versão 1.02 (XSD `TVerNFSe` aceita só `1\.02`; `DPS_v1.02.xsd`). O pacote anterior (`esquemas-xsd-v1.01-20260209.zip`) aceita 1.00 e 1.01.
- A produção tem dois ambientes de API: Ambiente 1 v1.01 (`/SefinNacional`) e Ambiente 2 v1.02 (`/v2`). Isto sugere transição por endereço, sem data de desligamento do Ambiente 1 publicada nas páginas lidas. `não verificado` até quando o Ambiente 1 v1.01 aceita DPS, e se o 1.02 vale também no Ambiente 1.
- A regra E0001 e E1260 rejeita versão de leiaute fora do prazo de aceitação ("O prazo de aceitação da versão do leiaute da DPS expirou"), sem data nas planilhas.
- Release 4 da NT 009 (Simples Nacional: "Evoluções para o Simples Nacional. Reflexos nos Emissores, DANFSe, layout e regras") prevista para 2026-12-24 em restrita e produção. Para MEI e Simples isso pode mexer no leiaute de novo em duas semanas. Marcar como risco: nosso foco é justamente o Simples.
- Mudanças do 1.02 que afetam a implementação: id da NFS-e passou a ter série da DPS + código alfanumérico de 4 posições (item 6); CNPJ alfanumérico (tipo caractere); `verCalcIBSCBS` na NFS-e; novos grupos de IBS/CBS; série da DPS por faixa (item 6).
- Diferença de leiaute 1.01 para 1.02 em padrões do XSD (comparei os dois pacotes): `TSIdDPS` de `DPS[0-9]{42}` para `DPS[0-9]{7}(1[0-9]{14}|2[0-9A-Z]{14})[0-9]{20}`; `TSChaveNFSe` de 50 dígitos para `[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9]`; `TSSerieDPS` de `^0{0,4}\d{1,5}$` para `[0-9]{1,4}|[0-8][0-9]{4}`.
- Decisão necessária do dono: emitir direto em 1.02 (Ambiente 2) e tratar o 1.01 como legado não suportado, ou suportar os dois. Recomendação: só 1.02, porque é o leiaute do XSD "atual" e o único que a documentação atual descreve.

## 5. Evento de cancelamento

Estado: formato, código e motivos `verificado`; prazo `não verificado` como número.

Fontes: Anexo II v1.02 (`https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual/anexo-ii-sefin-adn-pedregevt-evt-snnfse-v1.02-20261208.xlsx`), XSD `tiposEventos_v1.02.xsd`, manual do Emissor Público Nacional v1.0 seção 1.5.

- Rota: `POST /nfse/{chaveAcesso}/eventos`; mensagem em JSON com o XML do pedido (comunicação em JSON, DF-e em XML com a assinatura digital do emissor do evento). Nomes dos campos JSON: `não verificado`.
- Código do evento de cancelamento: `101101` (categoria 1, autor 01 emitente, ambiente 1 Sefin, sequência 01). Evento único por NFS-e (nSeqEvento = 001). Assinatura digital obrigatória no pedido. Planilha "TIPO EVENTOS DE NFSe", linha 1.
- Elemento do pedido (XSD `pedRegEvento`, tipo `TCPedRegEvt`, atributo `versao` = 1.02): filho `infPedReg` com atributo `Id` e `ds:Signature` opcional no XSD (obrigatória pela regra do Anexo II). Campos de `infPedReg`: `tpAmb`, `verAplic`, `dhEvento`, `CNPJAutor` ou `CPFAutor`, `chNFSe` (chave de 50), e o grupo `e101101` com `xDesc` (fixo "Cancelamento de NFS-e"), `cMotivo` e `xMotivo`.
- `cMotivo` do cancelamento: `1` Erro na Emissão; `2` Serviço não Prestado; `9` Outros. `xMotivo`: 15 a 255 caracteres. (Layout do Anexo II linhas 24 a 27 e XSD `TE101101`.) Observação: para cancelamento por substituição (`105102`) os motivos são outros (01 a 05 e 99); não é o nosso caso.
- `Id` do pedido: `PRE` + chave de acesso (50) + código do evento (6) = 59 posições (XSD `TSIdPedRegEvt`: `PRE[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9][0-9]{6}`). A assinatura é sobre `infPedReg` pelo `Id`, por analogia com a DPS (regra "o processo é o mesmo mantendo sempre um identificador único para o atributo Id na TAG a ser assinada", Manual Integrado). A raiz `evento` e o `Id` `EVT...` (62) são gerados pela Sefin ao aceitar.
- Prazo: não é um número nacional fixo. A regra E0822 rejeita cancelamento "fora do prazo limite para o cancelamento da NFS-e, conforme parametrização do município emissor" (Anexo II, planilha RN, linha 30). O prazo, o valor máximo (E0823) e a exigência de tomador identificado (E0824) vêm do convênio do município (`GET /parametros_municipais/{codigoMunicipio}/convenio`). `não verificado`: nome do campo e o valor para os municípios dos clientes. A tarefa de cancelamento (Tarefa 8) deve ler o prazo do parâmetro do município, não fixar constante.
- Outros bloqueios verificados: não cancela se já houver evento incompatível (E0840), se existir bloqueio municipal vigente (E0820, E0844), nem NFS-e com evento de tributos recolhidos vinculado (E0827).
- Cancelamento direto só vale quando permitido pelo município; fora do prazo existe o caminho "Solicitação de Análise Fiscal para Cancelamento" (`101103`), fora do escopo desta fase.

## 6. Identificador da DPS (Id) e chave de acesso

Estado: `verificado`.

Fontes: XSD `tiposSimples_v1.02.xsd` (`TSIdDPS`, `TSIdNFSe`, `TSChaveNFSe`, `TSNumDPS`, `TSSerieDPS`), Anexo I v1.02 linhas 4, 107, 111, 112.

- Id da DPS, 45 posições, atributo `Id` de `infDPS`: `"DPS"` + código do município emissor (7) + tipo de inscrição federal (1) + inscrição federal (14; CPF completa com zeros à esquerda) + série (5) + número da DPS (15). Tipo de inscrição: `1` CPF, `2` CNPJ (regra E0004). Padrão XSD: `DPS[0-9]{7}(1[0-9]{14}|2[0-9A-Z]{14})[0-9]{20}`; CNPJ aceita letras (alfanumérico).
- Série (`serie`): 1 a 5 dígitos; no Id vai com 5 posições (zeros à esquerda; completar com zeros é a leitura do "(5)" e da posição fixa do padrão de 20 dígitos finais). Faixas: 0 a 49999 aplicativo próprio; 50000 a 69999 emissor móvel; 70000 a 79999 emissor web; 80000 a 89999 transcrição manual. Regra E0010: série fora da faixa do emissor é rejeitada. Para a nossa API (aplicativo próprio), usar 1 a 49999 (padrão XSD aceita 1 a 4 dígitos ou 5 dígitos começando em 0 a 8). A faixa exata de "aplicativo próprio" no Anexo I linha 158 aparece como "00001 a 49999".
- Número (`nDPS`): `[1-9][0-9]{0,14}` (1 a 999999999999999, sem zero à esquerda no campo); no Id ocupa 15 posições com zeros à esquerda. Isto confirma a faixa que o `NumeroDps` do domínio deve validar (Tarefa 6): inteiro de 1 a 999999999999999.
- Chave de acesso da NFS-e, 50 posições: `[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9]`. O Id da NFS-e (53) é `"NFS"` + chave: código do município (7) + ambiente gerador (1) + tipo de inscrição (1) + inscrição (14) + nNFSe (13) + AAMM de emissão (4) + série da DPS (5) + código alfanumérico aleatório (4) + DV (1). DV por módulo 11 (nota no XSD e no Anexo I). A chave é gerada pela Sefin; o emissor não calcula, só valida o formato ao receber.
- Id do pedido de evento: ver item 5 (`PRE` + chave + 6 dígitos).
- No leiaute 1.01 a chave tinha 50 dígitos numéricos e o Id da DPS `DPS[0-9]{42}`. Sistemas com regex antiga quebram com CNPJ alfanumérico.

## 7. Gerador oficial de DANFSe

Estado: `verificado` pela leitura do código e da NT 008; não executado (Go ausente e Docker indisponível neste ambiente).

Fonte: `/home/caminhao/coding/praxis./praxis.contab/repos/calculadora-rtc-gerador-danfse` (commit `8d79e6b`, release 1.0.0 de 2026-10-22), `README.md`, `internal/controller/danfse.go`, `internal/controller/router.go`, `internal/service/danfse_preparation.go`, `internal/domain/models/models.go`, `Dockerfile`, `docs/nt-008-se-cgnfse-danfse-20260714-v1-02.pdf`.

- O XML autorizado é a entrada pretendida. A rota recebe o "XML bruto da NFS-e nacional" e exige raiz `NFSe` e `infNFSe/@Id` não vazio (`danfse_preparation.go`: "XML root element is %q, expected NFSe", "infNFSe Id is empty"). Ou seja: a NFS-e devolvida pela Sefin (com a DPS dentro e a `Signature`), não a DPS. A `Signature` é ignorada na leitura (o modelo Go só mapeia os campos que usa); o namespace não é checado.
- Chamado por HTTP, servidor Go (Echo). Não há CLI de PDF; há também `cmd/danfse-wasm` (núcleo compartilhado compilado para WebAssembly) e `cmd/danfse`.
- Porta: `8080` por padrão, variável `SERVER_PORT`.
- Rota: `POST /api/danfse`, `Content-Type: application/xml`, corpo = XML da NFS-e. Resposta `200 application/pdf` com `Content-Disposition: attachment; filename="danfse.pdf"`.
- Parâmetros de query opcionais: `stc` (0 válida, 1 substituída, 2 cancelada; muda a marca d'água) e `canhoto` (`true` padrão; `false` oculta o canhoto). Valores inválidos: HTTP 400.
- Erros: entrada inválida e também falhas internas voltam como `400` (limitação declarada no README, seção sobre `4xx` e `5xx`); 5xx sempre com mensagem genérica.
- Limite do XML: `XML_MAX_SIZE_BYTES`, padrão 5 MiB (teto 32 MiB). Rejeita DOCTYPE e entidades.
- Health: `GET /health/live` e `GET /health/ready`. Swagger em `/api/swagger-ui/`. Logs JSON em stderr; não loga XML, PDF nem identificadores fiscais.
- Docker: `Dockerfile` multi-estágio (Go 1.27.1, binário estático, alpine), `EXPOSE 8080`, `docker build -t danfse-go .` e `docker run -p 8080:8080 danfse-go:latest`.
- CORS aberto (`AllowOrigins: *`) e sem autenticação: nunca expor a porta fora da rede interna.
- QR code: o gerador monta `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=<Id sem "NFS">` (base fixa em produção para todos os ambientes). Notas de homologação ganham o mesmo QR de produção; verificar se isso é aceitável para os ensaios.
- Defasagem possível: o repositório está na NT 008 v1.02 (2026-07-14); a NT 008 vigente é a v1.03 de 2026-12-02 (`https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc/nt-008-se-cgnfse-danfse-v1-03.pdf`), e a Release 4 da NT 009 (2026-12-24) deve mudar o DANFSe do Simples. Não verificado se a versão 1.0.0 já renderiza todos os campos do leiaute 1.02. Antes de usar, rodar com uma NFS-e 1.02 real de produção restrita e comparar.
- Alternativa oficial: a API `GET /danfse/{chaveAcesso}` do ADN (manual ADN v2.1 produção restrita, seção 1.5) foi suspensa em produção em 2026-08-03 ("Desativação da API do DANFSe do ADN", tabela de implantações; NT 008 "foi sobrestada (suspensa) na data de 03 de agosto de 2026"). Por isso o PDF deve ser gerado localmente por este serviço (ou outro que siga a NT 008).
- Decisão de implantação (spec): o serviço Go roda como contêiner à parte (rede interna) e o módulo `emissao` chama `POST /api/danfse` pela porta `DanfseGateway`; se o serviço cair, a nota continua autorizada e o PDF fica pendente.

## 8. Bibliotecas Node

Estado: `verificado`. Ensaio em diretórios temporários em `/tmp/claude-1001/s/007169423808/scratchpad/npmtest` e `npmtest2`, Node 22.23.3, npm 10.9.9, `npm install --ignore-scripts`, nada instalado em `backend/`. Auditoria em 2026-12-13.

| Função | Biblioteca | `npm audit --omit=dev` | Observação |
| --- | --- | --- | --- |
| Ler PFX A1 (chave e certificado) | `node-forge@1.4.4` | 0 vulnerabilidades | lê PFX moderno (PBES2/AES) e antigo (RC2-40 e 3DES); a avaliação anterior achou alerta alto em 1.4.0, que 1.4.4 não tem |
| Assinar XMLDSig (enveloped, RSA) | `xml-crypto@6.4.0` | 0 vulnerabilidades (com `@xmldom/xmldom@0.8.15`, `xpath@0.0.33`) | assinou e verificou DPS de teste |
| Validar XML contra XSD | `xmllint-wasm@5.3.0` | 0 vulnerabilidades (só `@types/node` e `undici-types`) | libxml2 em WebAssembly, sem binário nativo |
| Alternativa para PFX | `pkijs@3.4.0` + `asn1js@3.0.10` | 0 vulnerabilidades | NÃO serve sozinha: falha em PFX antigo |

Ensaios feitos:

- PFX: gerei dois PFX de teste com chave descartável (`openssl pkcs12`, um moderno e um com `-legacy`, que usa RC2-40 e 3DES, o formato comum de A1 emitido por AC brasileira). `node-forge` leu os dois e extraiu chave e certificado. `pkijs` leu só o moderno (erro `Unknown "contentEncryptionAlgorithm": 1.2.840.113549.1.12.1.6` no antigo). O `tls.createSecureContext({ pfx })` nativo do Node 22 também falha no PFX antigo ("Unsupported PKCS12 PFX data") sem `--openssl-legacy-provider`. Conclusão: `node-forge` é a opção limpa para ler PFX de qualquer idade.
- Assinatura: `xml-crypto` produziu `<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">` sem prefixo (exigência E1228), com `rsa-sha256`, C14N 2001, transforms enveloped-signature e C14N, `Reference URI="#<Id>"`, `X509Data` do certificado, e a verificação com a chave pública passou. Para SHA-1 basta trocar os URIs (suportado pela biblioteca).
- XSD: `xmllint-wasm` compilou os pacotes 1.01 e 1.02 com as importações (`xmldsig-core-schema.xsd` e `tipos*.xsd` via `preload`) e reportou erros de conteúdo corretos (padrão do Id da DPS, elemento obrigatório faltando) em cerca de 130 a 190 ms. Achado: o XSD 1.01 tem o padrão `^0{0,4}\d{1,5}$` em `TSSerieDPS`; o libxml2 trata `^` e `$` como literais e rejeita série válida (`900`). O XSD 1.02 não tem esse problema. Serve de argumento para validar só 1.02.
- Os riscos de memória do certificado (string PEM em memória, strings JS não zeráveis) continuam como descritos em `docs/avaliacao-open-nfse.md`; a biblioteca não resolve isso. Mitigação: vida curta do objeto, sem log, sem cache entre escritórios, como a spec (seção 6).
- Pino das versões: usar versão exata (sem `^`) e lockfile; reexecutar `npm audit --omit=dev` ao instalar, pois o resultado de hoje não vale para sempre. O backend atual já tem alertas altos próprios na cadeia do Prisma (`docs/avaliacao-open-nfse.md`); não confundir com estes.
- Alternativa se algum pacote voltar a ter alerta alto: subprocesso `openssl pkcs12 -legacy` (leitura de PFX) e `xmllint --schema` (XSD). Risco: o `openssl` do sistema pode não ter o provedor legado; a senha e a chave passam por processo filho (argumentos visíveis em `ps`: usar `-passin fd:N` ou `stdin`, nunca `pass:`) e por arquivo temporário. Pior que a biblioteca em memória para a chave; só como plano B.
- Pacotes de XSD a embutir: `esquemas-xsd-v1.02-20261208.zip` (DPS, NFSe, pedRegEvento, evento e tipos), de `https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual/esquemas-xsd-v1.02-20261208.zip`. Não embutir ainda: confirmar a licença/uso e o hash do arquivo ao copiar para o repositório.

## Referência de terceiro: emissor-nfse-nacional (MIT)

Repositório `github.com/gabrielbuzziv/emissor-nfse-nacional` (licença MIT, lido em 2026-12-13, commit mais recente de 2026-11-17). Emissor de NFS-e direto na Sefin, em Cloudflare Worker e contêiner Node. Decisão do dono: não usar o código; portar a abordagem para o praxis.contab, reescrevendo do zero na nossa arquitetura. Se algum trecho for copiado um dia, o aviso de copyright MIT entra no arquivo.

Estado de tudo abaixo: `indício de terceiro`. Não é fonte oficial. Só vira `verificado` depois de ensaio em produção restrita. O repositório afirma ter emitido em produção para ME/EPP no Simples; MEI não foi testado em produção por ele.

| Item | O que o emissor faz | Efeito para nós |
|---|---|---|
| Assinatura | RSA-SHA256, digest SHA-256, canonicalização C14N 2001 inclusiva (`REC-xml-c14n-20010315`), transforms `enveloped-signature` e C14N. Assina o elemento `infDPS` pelo atributo `Id` (`URI="#Id"`). `KeyInfo` com `X509Certificate`. | Responde ao ponto 2.2: tentar SHA-256 primeiro. |
| Posição da `Signature` | Filha da raiz `DPS`, logo depois de `infDPS` (antes do fecho da raiz). | Bate com o XSD `TCDPS` e contradiz a planilha Anexo I. |
| Hosts | Produção `sefin.nfse.gov.br` e `adn.nfse.gov.br`; restrita `sefin.producaorestrita.nfse.gov.br` e `adn.producaorestrita.nfse.gov.br`. | Mesmo que a pesquisa oficial. |
| Caminhos | `/SefinNacional/dps/{idDps}`, `/SefinNacional/nfse/{chave}`, evento em `/nfse/{chave}/eventos`, DANFSe em `adn` `/danfse/{chave}`. | Confirmar o prefixo `/SefinNacional` contra o `/v2` do layout 1.02. |
| Número da DPS | Contador que nunca se repete; em E0014 (número já usado) avança para o próximo. | Igual à nossa regra de número nunca reutilizado. |
| Campos da DPS | `dhEmi` um minuto antes do relógio, horário de Brasília (evita E0008); série de 1 a 49999 (E0010); `tpEmit=1`; `cLocPrestacao` igual ao município do prestador. | Usar na Tarefa 3. |
| Leiaute | XSDs 1.01; na restrita já monta `finNFSe=0` e `cNBS` antes da descrição (NT 009). | Nós seguimos 1.02. |
| Rejeições | Tabela de códigos E0xxx por município, regime, serviço e tomador (`docs/rejeicoes.md`). | Base para o `classificador-erros` da Tarefa 4: mapear código para REJEITADA com motivo. |
| Fora do escopo dele | IBS/CBS, retenção, regime especial, endereço do tomador no Brasil, obra, evento, 13 códigos de obra e 19 de evento. | Nosso plano também deixa fora na primeira entrega. |

Divergências deliberadas do nosso lado: assinatura com `xml-crypto` e conferência com `xmllint` (ele monta a assinatura à mão com `createSign`); fila no Postgres e consulta antes de reenviar (ele grava o estado `unknown` e consulta `/dps/{id}`, mesma ideia); certificado em envelope AES-256-GCM no banco (ele guarda em segredo da Cloudflare).

## Perguntas para o dono

1. Layout: emitir só em 1.02 (Ambiente 2, `/v2`) e ignorar o 1.01? Recomendação: só 1.02.
2. Há certificado A1 ICP-Brasil (de teste ou de um cliente piloto) para ensaiar em produção restrita? Sem ele não dá para fechar os itens `não verificado` (algoritmos de assinatura, posição de `Signature`, campos JSON, limite de taxa, versão aceita na restrita).
3. Autoriza ensaiar as duas combinações de assinatura (SHA-256 e SHA-1) em produção restrita para descobrir a aceita? Recomendação: sim, começando por SHA-256.
4. A Release 4 da NT 009 (Simples Nacional, 2026-12-24) pode alterar o leiaute das notas do nosso público. Aceita planejar a Tarefa 5 (montagem da DPS) depois dessa data, ou construir já em 1.02 e adaptar? Recomendação: construir já, com o leiaute isolado numa porta, e revalidar em 2026-12-24.
5. O prazo de cancelamento depende do município. Quais municípios os primeiros clientes usam? Precisamos do código IBGE para consultar o convênio.
6. Serviço de DANFSe: aceita rodar o contêiner Go oficial na mesma máquina do backend (porta interna 8080, sem exposição externa)?

## Bloqueios para as próximas tarefas (resumo)

- Tarefa 3 (certificado): desbloqueada (`node-forge@1.4.4`).
- Tarefa 4 (assinador): bloqueada em parte: algoritmos e posição exata da `Signature` na DPS ficam `não verificado` até ensaio em restrita.
- Tarefa 5 (montagem e envio): bloqueada em parte: nomes dos campos JSON do `POST /nfse`, URL base e limite de taxa; Id, série, número e chave desbloqueados.
- Tarefa 8 (cancelamento): bloqueada em parte: nomes dos campos JSON do evento e prazo por município; código `101101`, motivos e `Id` desbloqueados.
