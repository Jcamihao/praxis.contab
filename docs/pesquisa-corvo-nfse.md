# Pesquisa: o que aprender do Corvo NFS-e (2026-12-05)

Repositório estudado: <https://github.com/corvo-technology/corvo-nfse> (API de emissão de NFS-e, NF-e e NFC-e; TypeScript, NestJS, TypeORM, Postgres). Clonado em pasta temporária fora do projeto; nada dele está neste repositório.

## Licença: regra que vale para tudo abaixo

O Corvo é **AGPL-3.0-only**. Copiar código dele para o praxis.contab obrigaria a abrir o código do contab para quem usa o app pela rede. Por isso a decisão é **não copiar código nem texto de documentação**. Usamos as ideias e os fatos (contrato da calculadora, datas, limites), que vêm de fontes oficiais, e reescrevemos do zero. Exceções livres: `open-nfse` (SDK de NFS-e nacional da mesma organização, **MIT**) e os pacotes oficiais públicos (XSDs da SEFAZ, calculadoras da Receita, MIT). Dúvida jurídica sobre o que é "cópia": decidir com advogado, não com o agente.

## O que é igual e o que é diferente

O Corvo **emite** notas. O contab **confere** notas já emitidas (Fase 1) e vai **emitir** na Fase 2 (ver a seção 15 da spec). Os dois chamam a mesma calculadora RTC da Receita.

## Achados aproveitáveis (fatos, a confirmar com a calculadora real)

Alta prioridade, entram no plano como Tarefa 7b:

1. **Calculadora 1.7.2/V0073** (a nossa é a 1.6.1). A 1.7.2 muda o arredondamento: cada valor publicado é arredondado uma vez e os totais são a soma dos itens exibidos (`vIBS = vIBSUF + vIBSMun`). Isso mexe nos centavos do nosso comparador. A 1.7.x exige Java 25; a partida leva cerca de 4 minutos e usa cerca de 714 MiB.
2. **1.7.3/V0074**: o Corvo não adotou porque ela aplica alíquotas de 2027 desde 01/11/2026 (issue 28 do repositório da Receita). Para conferir notas de 2027 isso pode ser exatamente o que precisamos. Testar antes de decidir; não sabemos se ela muda o resultado de 2026.
3. **Fixar o commit da tag** no Dockerfile e parar o build se a tag mudar. A Receita moveu a tag `1.7.2` de commit em 2026-11-25.
4. **Base de IBS/CBS da NFS-e** vem do endpoint `POST /calculadora/nfse/base-calculo` (valor − desconto − ISS em 2026), não do valor bruto. Verificado em 2026-12-05: o nosso código **não usa** esse endpoint. Verificar na Tarefa 10 se a conferência de NFS-e está usando a base certa.
5. **`memoriaCalculo`** fica em `tribCalc.IBSCBS.memoriaCalculo` desde a 1.7.0 (antes ficava em cada grupo). O nosso `rtc.facade.ts` lê o formato antigo.
6. **Campos da NF-e do Simples** (NT 2026.005, produção em 14/12/2026 segundo fonte secundária deles): `tpRegimeIBSCBS`, `cAtivSN`, `gTribSN`. Quando a nota trouxer, o importador deve ler da nota, em vez do cadastro do cliente.

Média prioridade:

7. Validar NBS, CST, cClassTrib e cIndOp na calculadora com a data da competência (cache de 6 h, limpo quando a versão da calculadora muda). Novo tipo de apontamento da Conferência.
8. Disjuntor (circuit breaker) em torno da calculadora. Já temos retry e fila com concorrência 3.
9. Campos que a conciliação deles compara: ISS, base do ISS, CBS, IBS total, IBS estadual, IBS municipal e base de IBS/CBS; o valor líquido é só registrado. Conferir se o nosso comparador cobre a divisão estadual/municipal e a base.
10. Script semanal que abre aviso quando um repositório da Receita ganha versão nova (`gh api` nas tags).
11. Consulta de CNPJ (BrasilAPI, com minhareceita de reserva) para preencher o cadastro do cliente. Exige o cabeçalho `User-Agent` (sem ele, 403). Manda o CNPJ do cliente a um terceiro: só com aprovação do dono e opcional.

Baixa prioridade:

12. Validação XSD da NF-e com o pacote oficial `PL_010h_v1.03` e `xmllint-wasm`. O pacote pode não conhecer o layout novo com IBS/CBS: só como aviso, nunca como bloqueio.
13. Recapturar fixtures reais da calculadora para testes de contrato (capturar as nossas, sem copiar as deles).

## Para a Fase 2 (emissão): o que o Corvo mostra que é difícil

- NFS-e nacional: DPS montada e assinada com certificado A1, envio à Sefin, produção restrita antes da produção, `Idempotency-Key`, consulta antes de reenviar após timeout, rate limit do governo, proxy.
- Layout muda por nota técnica: NT 009 (releases em 07/12/2026 e 24/12/2026), com troca de layout em data de corte. Ato Conjunto RFB/CGIBS nº 7/2026: IBS/CBS destacados a partir de 01/01/2027 (regime regular) e 01/03/2027 (demais hipóteses do Simples).
- NF-e e NFC-e: o Corvo mantém só em homologação; produção bloqueada por flag.
- Numeração da DPS reservada antes da montagem; número consumido nunca volta à sequência.

## O que NÃO levar

Cobrança e créditos, MCP, webhooks de venda, conectores de pagamento, SDKs, painel deles. A cobrança por módulo fica na plataforma Praxis.

## Limites desta pesquisa

Li README, `docs/fiscal/limitations.md`, `docs/fiscal/rtc/README.md`, o runbook de atualização da calculadora, o mapper, o cliente HTTP, o catálogo, a conciliação e o script de versões. Não rodei o Corvo. Datas marcadas como "fonte secundária" vêm do próprio texto dele e não foram confirmadas por mim.
