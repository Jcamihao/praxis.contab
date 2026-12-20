# Esquemas XSD da NFS-e padrão nacional (Sefin Nacional) — leiaute 1.02

- **Origem:** portal da NFS-e (Receita/SRB), página "Documentação técnica / Documentação atual":
  `https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual/esquemas-xsd-v1.02-20261208.zip`
  (baixado pelo endereço binário `.../@@download/file`).
- **Data da cópia:** 2026-12-17.
- **SHA-256 do zip:** `1674752917cda3f7d7ba318c4550e2dd9a1c5af93009680f24f42616db4529e3`
  (o zip versionado aqui é o mesmo arquivo baixado; `sha256sum esquemas-xsd-v1.02-20261208.zip` deve bater).
- **Conteúdo versionado:** os 10 XSD de `1.02/` do pacote, extraídos sem alteração, usados pelo validador
  (`src/emissao/infra/dps/validador-xsd-nacional.ts`) e pelos testes.
- **Licença/uso:** documentos oficiais publicados pelo governo federal para conformidade dos emissores;
  uso aqui é técnico (validação de leiaute), sem alteração do material. Decisão do dono em 2026-12-17
  (ver `docs/pesquisa-sefin-nfse.md`, item 8: "registrar o hash ao copiar").
- **Vigência:** leiaute 1.02 em produção desde 2026-12-08 (NT 009, Releases 1 a 3). Risco conhecido:
  Release 4 da NT 009 prevista para 2026-12-24 pode publicar novo pacote (Simples Nacional). Revalidar nesta
  pasta e no `camadas`/specs quando sair.
