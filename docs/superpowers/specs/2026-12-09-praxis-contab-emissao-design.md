# praxis.contab: módulo `emissao` (Fase 2), desenho

Data: 2026-12-09. Estado: rascunho para revisão do dono. Complementa a seção 15 da spec do núcleo (`2026-11-18-praxis-contab-nucleo-conferencia-design.md`). Pesquisa de apoio: `docs/pesquisa-corvo-nfse.md` e `docs/avaliacao-open-nfse.md`.

## 1. Objetivo e escopo

O escritório de contabilidade emite NFS-e no padrão nacional em nome de clientes MEI e Simples Nacional, calcula IBS/CBS antes de emitir pelo núcleo `integracao-rtc`, guarda o XML e o PDF da nota, e entrega a nota autorizada à Conferência. A primeira entrega cobre: emitir, consultar, baixar XML e PDF, e cancelar. Ficam de fora: NF-e e NFC-e, substituição de nota, eventos de manifestação, procuração eletrônica e as telas do front.

Critério de sucesso: emitir uma nota real em produção restrita da Sefin, sem duplicar nota após timeout, com o certificado A1 protegido conforme a seção 6.

## 2. Decisões já tomadas

Do dono, em 2026-12-05 e 2026-12-08:
- O módulo é construído por nós e mora no praxis.contab (`src/emissao`), inspirado no Corvo, sem copiar código AGPL.
- A primeira entrega é só NFS-e padrão nacional para MEI e Simples Nacional.
- O cliente entrega o certificado A1 ao escritório. Ele é guardado cifrado no banco, com a chave de cifra fora do banco.

Desta sessão (2026-12-09):
- Escrevemos o nosso cliente. O `open-nfse` serve só como referência de leitura: está antes da versão 1.0, tem alertas de segurança de dependências, guarda a chave privada em cache em memória e usa contador de DPS em memória. As fontes oficiais (manual e XSDs da NFS-e nacional) mandam.
- Gestão de chaves: cifra em envelope. Cada certificado é cifrado com uma chave própria (AES-256-GCM), e essa chave é cifrada pela chave mestra do ambiente do servidor. A interface permite trocar por KMS depois sem mexer no resto.
- Fila de emissão no próprio Postgres, com `FOR UPDATE SKIP LOCKED`. Número da DPS e idempotência ficam na mesma transação.
- PDF pelo gerador oficial da Receita (repositório em Go, já clonado em `repos/`), como serviço Docker próprio com imagem fixada por commit, no mesmo padrão das calculadoras.

## 3. Componentes de `src/emissao`

O módulo é dono dos próprios dados, usa `@ModuloRequerido('emissao')`, tem RLS por escritório e não tem chave estrangeira para outros módulos (regras 1, 4 e 5 da seção 4 da spec do núcleo).

1. `certificados`: guarda o A1 por cliente com cifra em envelope. Expõe apenas "assinar este XML" e "abrir canal mTLS". A chave privada nunca sai deste componente.
2. `dps`: monta a DPS no layout oficial a partir dos dados do cliente e do serviço e valida contra o XSD antes de qualquer envio.
3. `assinatura`: assina a DPS e os eventos com XMLDSig, usando `certificados`.
4. `sefin`: cliente HTTP da Sefin nacional com mTLS, produção restrita primeiro, disjuntor próprio, consulta antes de reenviar após timeout e respeito ao limite de taxa.
5. `fila`: tabela de pedidos, worker, número da DPS reservado na transação e `Idempotency-Key`.
6. `documentos`: guarda o XML autorizado e pede o PDF ao gerador oficial.
7. `api`: emitir, consultar, baixar e cancelar.
8. Porta para a Conferência: a nota autorizada é entregue por uma interface, sem chave estrangeira.

O cálculo de IBS/CBS antes de emitir usa o `integracao-rtc` existente, inclusive `nfse/base-calculo`.

## 4. Fluxo e estados

1. O usuário chama `POST /emissoes` com `Idempotency-Key` e os dados da nota.
2. Em uma única transação, a API valida os dados, reserva o próximo número da DPS do cliente e grava o pedido como `PENDENTE`. Se a mesma chave já existe, devolve o pedido existente.
3. O worker pega o pedido e calcula IBS/CBS pelo `integracao-rtc`. Se a calculadora estiver fora do ar, o pedido volta à fila com espera crescente.
4. O worker monta a DPS, valida no XSD, assina e envia à Sefin.
5. Com a resposta autorizada, grava o XML, pede o PDF e marca `AUTORIZADA`. A nota é entregue à Conferência pela interface.

Estados: `PENDENTE`, `ENVIANDO`, `AUTORIZADA`, `REJEITADA` (final, com os motivos da Sefin no pedido), `INCERTA`, `CANCELANDO` e `CANCELADA`.

`INCERTA` ocorre após timeout ou resposta ilegível depois do envio. O worker não reenvia às cegas: consulta a Sefin pelo identificador da DPS. Se a nota existe, o pedido vira `AUTORIZADA`; se não existe, volta a `PENDENTE`. O cancelamento é um evento assinado e usa a mesma idempotência.

Regra central: o número da DPS é reservado uma vez e nunca reutilizado, mesmo se a emissão falhar.

## 5. Erros

- Recusa fiscal: `REJEITADA`, sem retentativa.
- Falha de transporte: `INCERTA` ou retentativa com espera crescente.
- Limite de taxa: espera respeitando o limite informado.
- Disjuntor próprio para a Sefin, não compartilhado com o `integracao-rtc`: uma falha opcional não pode bloquear outra operação.
- Mensagens ao usuário em português claro, sem detalhe técnico do certificado.

## 6. Segurança do certificado [SEG, nível máximo]

- Cifra em envelope: AES-256-GCM por certificado; a chave própria é cifrada pela chave mestra do ambiente; a senha do PFX é cifrada junto. Um backup do banco sozinho não abre nenhum certificado.
- O PFX é aberto só dentro da operação (assinar ou abrir o canal mTLS) e descartado depois. Sem cache de chave PEM e sem compartilhamento entre clientes ou escritórios.
- Senha, PFX e chave privada nunca aparecem em log, resposta, mensagem de erro nem na fila.
- O upload valida o certificado (validade e CNPJ do titular igual ao do cliente) antes de guardar. Certificado vencido bloqueia a emissão e avisa, sem tentar enviar.
- Rotação da chave mestra recifra só as chaves próprias.
- O log do cliente da Sefin não registra a URL completa nem identificadores além do necessário.
- RLS por escritório em certificados, pedidos e documentos. Só o worker acessa o certificado, por uma função do módulo, nunca por query de rota.
- Revisor sonnet obrigatório nas tarefas que tocam certificado, e mutantes: senha em log, PFX em resposta, certificado de outro escritório, cache de chave.

## 7. A verificar nas fontes oficiais antes de implementar

Marcados como não verificados; nada disto pode ser presumido:
- Se a Sefin nacional oferece consulta por identificador da DPS, e o nome e formato dessa consulta.
- Regras exatas de assinatura XMLDSig (algoritmos, o que é assinado, posição da assinatura).
- Endereços e regras de produção restrita, mTLS e limite de taxa.
- Layout vigente da DPS (a NT 009 está em transição; a troca é por data de corte).
- Formato do evento de cancelamento e prazos permitidos.
- Se o gerador oficial de DANFSe aceita o XML autorizado diretamente e como é chamado.

## 8. Testes

- Sefin falsa (servidor HTTP local), no padrão do `integracao-rtc`: autorizada, rejeitada, timeout, resposta ilegível e limite de taxa.
- Certificado de teste gerado na hora (PFX autoassinado). Nenhum certificado real entra em repositório nem em teste.
- Idempotência: a mesma chave duas vezes gera um pedido; timeout seguido de consulta gera uma nota; dois workers simultâneos não pegam o mesmo pedido.
- Mutantes de segurança da seção 6.
- Ensaio contra produção restrita da Sefin só no fim, manual, com certificado de teste do dono. Não é automatizado.

## 9. Tarefas previstas (uma por vez, cada uma com revisor sonnet)

1. Tabelas, RLS e interface de chaves (envelope).
2. Cofre de certificados e upload com validação [segurança].
3. Montagem da DPS, validação no XSD e assinatura.
4. Cliente da Sefin com disjuntor próprio, consulta e classificação de erros.
5. Fila, número da DPS e idempotência no Postgres.
6. API de emitir e consultar, mais cálculo pré-emissão pelo `integracao-rtc`.
7. Documentos: XML guardado e PDF pelo gerador oficial em Docker.
8. Cancelamento por evento.
9. Entrega da nota autorizada à Conferência.
10. Ensaio em produção restrita e HANDOFF.

As telas do front ficam para depois, junto das Tarefas 8 a 10 da Fase 1. As tarefas 3 a 5 e 8 dependem da leitura da seção 7.

## 10. Riscos

- Responsabilidade fiscal de emitir em nome de terceiros.
- Nem todo município está no emissor nacional.
- Layouts mudam por nota técnica.
- Custo e segurança de guardar certificados de clientes.
- Dependência da disponibilidade e do limite de taxa da Sefin.
- Licença AGPL se alguém copiar código do Corvo.

## 11. Decisões abertas do dono

- Hospedagem (afeta onde mora a chave mestra e a possibilidade de KMS).
- Termo de responsabilidade do escritório e contrato jurídico.
- Procuração eletrônica fica fora da primeira entrega; decidir se entra depois.
- Migração para Prisma 7 e versão do Node, que afetam a base onde o módulo será construído.
