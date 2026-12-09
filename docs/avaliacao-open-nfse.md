# Avaliação inicial: open-nfse

Pesquisa documental em 2026-12-08. Recomenda-se um protótipo isolado, não adoção definitiva antes da revisão técnica e de segurança.

- O fork do Corvo (https://github.com/corvo-technology/open-nfse) deriva de https://github.com/Fm-s/open-nfse. O manifesto do projeto original declara licença MIT. Confirmar a licença e a procedência do commit escolhido antes de instalar.
- O README descreve emissão para MEI e Simples, certificado A1, assinatura, comunicação com a Sefin, consulta, cancelamento, validação e DANFSe. São alegações do projeto, ainda não verificadas por execução local ou contra produção restrita.
- A API ainda está antes da versão 1.0 e pode mudar. Fixar versão ou commit e isolar a biblioteca por uma porta própria do módulo de emissão.
- O manifesto do projeto original declara ESM e Node >=20; verificar compatibilidade real com o NestJS atual, inclusive as versões transitivas. A biblioteca do npm e o fork do Corvo não devem ser presumidos idênticos.
- O contador de DPS e o armazenamento de retentativas em memória são exemplos, insuficientes para garantir recuperação após falha. Projetar persistência e concorrência no Postgres, consultar antes de reenviar após timeout e testar contra duplicidade.
- A conferência da base de IBS/CBS da NFS-e permanece pendente. Validar layouts, deduções, segurança do A1 e DANFSe contra fontes oficiais e produção restrita antes de emissão real.
- Não foi feita auditoria de segurança, instalação, teste de compatibilidade, teste de emissão, avaliação de vulnerabilidades nem validação fiscal nesta pesquisa.

## Protótipo de compatibilidade (2026-12-08)

O fork foi clonado em `/tmp/praxis-open-nfse-prototipo`, commit `4c0c4e846cf870acc5edecebb1766176789892da`; seu arquivo LICENSE declara MIT. `npm ci --ignore-scripts` falhou por divergência entre manifesto e lockfile. `npm install --ignore-scripts` permitiu construir o pacote, mas alterou o lockfile apenas na cópia temporária, portanto não constitui instalação reproduzível.

No Node 20.20.2, importar a biblioteca falhou: `undici` 8.10.0 exige Node >=22.19.0 e lançou erro em execução. No Node 22.23.3, um contexto NestJS carregou `NfseClient` por importação dinâmica ESM. O ensaio reproduzível está em `backend/prototipos/open-nfse/verificar.cjs`; executar após construir o fork: `OPEN_NFSE_DIST=/tmp/praxis-open-nfse-prototipo/dist/index.js node backend/prototipos/open-nfse/verificar.cjs`, usando Node 22.19 ou superior.

O teste cobre somente carregamento, sem criação de cliente, DPS, assinatura, certificado, comunicação, homologação ou auditoria. Não alterar a versão Node do produto sem avaliar dependências e testes do projeto. Antes da adoção, resolver a instalação reproduzível, confirmar versão e lockfile e executar validação de segurança e fiscal.

O backend existente também foi testado em Node 22.23.3: build, lint, formatação e 18 suítes / 415 testes passaram com PostgreSQL local. A configuração oficial do projeto não foi alterada; teste de contrato contra as calculadoras e implantação não foram executados nesta verificação.

## Instalação reproduzível do protótipo

Em 2026-12-08, o lockfile foi corrigido somente na cópia temporária com `npm install --ignore-scripts`. O diff está em `backend/prototipos/open-nfse/lockfile.patch` e aplica-se ao commit `4c0c4e846cf870acc5edecebb1766176789892da`. Uma segunda cópia limpa desse commit recebeu o patch e passou em `npm ci --ignore-scripts --no-audit --no-fund`, `npm run build` e no ensaio NestJS com Node 22.23.3. Isto valida a receita do protótipo neste ambiente; não instala a dependência no produto nem garante a disponibilidade futura dos pacotes. Ainda são necessárias revisão das dependências, segurança e integração fiscal.

## Revisão inicial de segurança (2026-12-08)

`npm audit --omit=dev` na cópia temporária do fork com o lockfile do protótipo relatou três pacotes com alertas: `fast-xml-parser` 5.11.0 (moderado), `node-forge` 1.4.0 (alto) e `undici` 8.10.0 (alto). Entre os avisos constam PKCS#12 no node-forge (GHSA-jc66-7q78-782g) e validação TLS no undici (GHSA-2m5v-pch6-74hx); a aplicabilidade exata aos fluxos usados não foi demonstrada. `npm audit fix --ignore-scripts` falhou com erro do npm (`edgesOut`), sem resolver os alertas. Não adotar o patch de lockfile do protótipo como versão pronta para produção.

O backend atual também foi auditado: cinco pacotes com alertas (quatro altos ligados à cadeia do Prisma e um moderado no fast-xml-parser). O npm propõe Prisma 7 para os alertas da cadeia; compatibilidade e impacto ainda não foram avaliados. `npm audit` relata dependências afetadas, não prova exploração real.

Código inspecionado: o provider padrão mantém senha/PFX na closure e guarda o certificado convertido em cache; a chave privada passa a ser string PEM em memória. `close()` fecha o dispatcher, mas não limpa o cache do provider. Strings JavaScript não permitem garantir apagamento imediato. Usar instâncias de vida curta, nunca registrar credenciais/chaves, fechar o cliente e evitar compartilhamento entre clientes/escritórios; revisar o provider e o isolamento antes de integrar. O cliente HTTP registra URL completa em debug quando configurado logger, exigindo sanitização por possível exposição de identificadores. Não foram executados testes de penetração, análise completa de TLS ou teste com certificados reais.

## Atualização de dependências do backend (2026-12-08)

No backend, `fast-xml-parser` foi atualizado para 5.12.1 e `effect` para 3.22.6 por override específico de `@prisma/config`; também foi atualizada a transitiva `cross-spawn` de desenvolvimento. Prisma e cliente continuam 6.19.3. O override altera versão fixada pelo fornecedor do Prisma e pode ter incompatibilidades não cobertas; reavaliar após atualização oficial. Prisma generate e migrate deploy foram verificados; build, lint, formatação e 415 testes passaram com Node 22 e PostgreSQL.

Após as mudanças, `npm audit --omit=dev` reporta três pacotes com severidade alta na mesma cadeia `prisma` → `@prisma/config` → `deepmerge-ts`; o npm recomenda migração principal para Prisma 7, ainda não avaliada. O audit completo também reporta 20 pacotes moderados de desenvolvimento, nenhum crítico. O impacto explorável de cada alerta não foi confirmado. Os alertas do protótipo open-nfse permanecem e não são corrigidos por esta mudança.
