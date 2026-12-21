# Changelog

Formato: [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Versionamento: [SemVer](https://semver.org/lang/pt-BR/).

## [0.2.0] - 2026-12-21

Primeira versão marcada. Núcleo de conferência pronto e Fase 2 (emissão de NFS-e) em andamento, só backend.

### Adicionado

- **Conferência:** login com sessão e CSRF, módulos por escritório, RLS por escritório, clientes, envio de XML (NF-e e NFS-e padrão nacional), cálculo pelas calculadoras RTC (1.7.2), comparação, reprocessar, avisos de classificação e exportação CSV.
- **Emissão (módulo `emissao`):**
  - cofre de certificados A1 cifrado em envelope (AES-256-GCM) com rotação da chave mestra;
  - montador da DPS (leiaute 1.02), validador XSD oficial e assinador XMLDSig (algoritmos provisórios, não verificados);
  - cliente da Sefin com mTLS, classificador de erros e disjuntor próprio (campos e códigos do fio não verificados);
  - pedidos com idempotência por chave, numeração atômica da DPS, máquina de estados e worker com reivindicação `FOR UPDATE SKIP LOCKED` (policy `modo_worker_leitura`, só leitura);
  - rotas `POST /emissoes`, `GET /emissoes` e `GET /emissoes/:id`.
- Documentação: contrato da API, `docs/PROMPT-TELAS.md` (entrada do front em Angular), plano, spec e pesquisa da Sefin.

### Alterado

- `LeitorCliente` da emissão lê pela interface pública de `conferencia`.

### Pendente

- Baixar XML e PDF, cancelamento e cálculo pré-emissão de IBS/CBS (bloqueado por decisão do dono).
- Teste real na produção restrita, com certificado A1 e bundle de ACs.
- Estado terminal para pedido com `dados` corrompido, antes de ligar o worker em produção.
