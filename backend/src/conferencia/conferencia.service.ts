// Serviço da conferência: grava o envio (criar) e processa cada documento pela calculadora
// (processar, em segundo plano). Todo acesso a dado de escritório passa por comEscritorio.
// Nunca logar XML, CNPJ ou nome de arquivo: só ids e o nome da classe do erro.
import { createHash } from 'crypto';
import { readFile } from 'fs/promises';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ErroApi } from '../comum';
import {
  RtcFacade,
  RtcIndisponivelError,
  type ItemRtc,
  type OperacaoRtc,
  type ResultadoRtc,
} from '../integracao-rtc';
import { TenantPrismaService } from '../prisma';
import { FilaProcessamento } from './fila';
import { extrairDocumento } from './importador/importador-xml';
import { XmlRejeitadoError, type MotivoRejeicao } from './importador/tipos';
import {
  consolidarItens,
  planejar,
  type AvisosPorItem,
  type ItemPersistido,
} from './processador';

const LIMITE_ARQUIVOS = 200;
const TAMANHO_MAXIMO = 5 * 1024 * 1024;
const CONCORRENCIA = 3;
const TENTATIVAS_CALCULO = 2;

export const OPCOES_CONFERENCIA = 'OPCOES_CONFERENCIA';
export type OpcoesConferencia = { esperaRetryMs: number };

type Arquivo = {
  nome: string;
  conteudo?: Buffer;
  caminho?: string;
  hash?: string;
};
type Tx = Prisma.TransactionClient;

const sha256 = (conteudo: Buffer): string =>
  createHash('sha256').update(conteudo).digest('hex');

// Trava a linha da conferência: documentos da mesma conferência gravam um de cada vez,
// assim a contagem de 'processando' e a merge de versoes não se perdem em concorrência.
async function bloquearConferencia(
  tx: Tx,
  escritorioId: string,
  conferenciaId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Conferencia" WHERE "id" = ${conferenciaId} AND "escritorioId" = ${escritorioId} FOR UPDATE`;
}

// Só nome da classe do erro vai para log: a mensagem pode ecoar dado do cliente.
const nomeDoErro = (erro: unknown): string =>
  erro instanceof Error ? erro.name : typeof erro;

async function fecharSeNecessario(
  tx: Tx,
  escritorioId: string,
  conferenciaId: string,
): Promise<void> {
  const processando = await tx.documento.count({
    where: { escritorioId, conferenciaId, status: 'processando' },
  });
  if (processando === 0) {
    await tx.conferencia.update({
      where: { id: conferenciaId, escritorioId },
      data: { status: 'concluida' },
    });
  }
}

@Injectable()
export class ConferenciaService {
  private readonly logger = new Logger(ConferenciaService.name);
  private readonly fila = new FilaProcessamento(CONCORRENCIA);

  constructor(
    @Inject(TenantPrismaService) private readonly tenant: TenantPrismaService,
    @Inject(RtcFacade) private readonly rtc: RtcFacade,
    @Inject(OPCOES_CONFERENCIA) private readonly opcoes: OpcoesConferencia,
  ) {}

  // Grava a conferência e os documentos, devolve o id e só então calcula (em segundo plano).
  async criar(
    escritorioId: string,
    arquivos: Arquivo[],
  ): Promise<{ id: string }> {
    if (arquivos.length > LIMITE_ARQUIVOS) {
      throw new ErroApi(
        413,
        'LIMITE_ARQUIVOS',
        `O envio aceita no máximo ${LIMITE_ARQUIVOS} arquivos.`,
      );
    }

    const conferencia = await this.tenant.comEscritorio(escritorioId, (tx) =>
      tx.conferencia.create({
        data: { escritorioId, versoes: {} },
        select: { id: true },
      }),
    );

    const aCalcular: string[] = [];
    let falhaInesperada: unknown;
    for (const arquivo of arquivos) {
      try {
        const conteudo = arquivo.conteudo ?? (await readFile(arquivo.caminho!));
        const documentoId = await this.gravarArquivo(
          escritorioId,
          conferencia.id,
          { ...arquivo, conteudo },
        );
        if (documentoId) aCalcular.push(documentoId);
      } catch (erro) {
        // Falha que não é duplicata: segue com os demais e propaga no fim (o reenvio é seguro,
        // porque o que já foi gravado vira duplicata e é descartado).
        falhaInesperada ??= erro;
      }
    }

    if (aCalcular.length === 0) {
      await this.tenant.comEscritorio(escritorioId, async (tx) => {
        await bloquearConferencia(tx, escritorioId, conferencia.id);
        await fecharSeNecessario(tx, escritorioId, conferencia.id);
      });
    }
    for (const documentoId of aCalcular) {
      this.fila.enfileirar(() =>
        this.processarSeguro(escritorioId, documentoId),
      );
    }
    if (falhaInesperada !== undefined) {
      this.logger.error(
        `Falha ao gravar documento de conferência ${conferencia.id}: ${nomeDoErro(falhaInesperada)}`,
      );
      throw falhaInesperada instanceof Error
        ? falhaInesperada
        : new Error('Falha ao gravar documento');
    }
    return { id: conferencia.id };
  }

  // Reprocessa um documento em falha_temporaria ou pendente. Devolve ao chamador antes do cálculo.
  async reprocessar(
    escritorioId: string,
    conferenciaId: string,
    documentoId: string,
  ): Promise<void> {
    await this.tenant.comEscritorio(escritorioId, async (tx) => {
      // Trava antes de ler o estado: dois reprocessamentos do mesmo documento se serializam
      // e o segundo já enxerga o estado novo (vira 409).
      await bloquearConferencia(tx, escritorioId, conferenciaId);
      const doc = await tx.documento.findFirst({
        where: { id: documentoId, conferenciaId, escritorioId },
        select: { status: true },
      });
      if (!doc) {
        throw new ErroApi(404, 'NAO_ENCONTRADO', 'Documento não encontrado.');
      }
      if (doc.status !== 'falha_temporaria' && doc.status !== 'pendente') {
        throw new ErroApi(
          409,
          'ESTADO_INVALIDO',
          'Documento não pode ser reprocessado neste estado.',
        );
      }
      // updateMany com o estado lido: se outro reprocessamento mexeu antes, não há linha e vira 409.
      const marcado = await tx.documento.updateMany({
        where: { id: documentoId, escritorioId, status: doc.status },
        data: { status: 'processando', pendencia: null },
      });
      if (marcado.count !== 1) {
        throw new ErroApi(
          409,
          'ESTADO_INVALIDO',
          'Documento não pode ser reprocessado neste estado.',
        );
      }
      await tx.conferencia.update({
        where: { id: conferenciaId, escritorioId },
        data: { status: 'processando' },
      });
    });
    this.fila.enfileirar(() => this.processarSeguro(escritorioId, documentoId));
  }

  // Entrega automática (módulo emissão): diz se a chave já tem documento, para o adaptador
  // não chamar criar de novo e deixar conferência vazia. A garantia final continua sendo a
  // unique (escritorioId, chaveAcesso) do banco.
  async chaveJaRecebida(
    escritorioId: string,
    chaveAcesso: string,
  ): Promise<boolean> {
    const documento = await this.tenant.comEscritorio(escritorioId, (tx) =>
      tx.documento.findUnique({
        where: { escritorioId_chaveAcesso: { escritorioId, chaveAcesso } },
        select: { id: true },
      }),
    );
    return documento !== null;
  }

  // Só para teste: espera a fila de cálculo esvaziar. Fora da API pública (index.ts).
  aguardarFila(): Promise<void> {
    return this.fila.aguardar();
  }

  // Grava um arquivo em transação própria. Devolve o id se o documento precisa ser calculado.
  private async gravarArquivo(
    escritorioId: string,
    conferenciaId: string,
    { nome, conteudo, hash }: Arquivo & { conteudo: Buffer },
  ): Promise<string | undefined> {
    let dados: Prisma.DocumentoUncheckedCreateInput;
    try {
      dados = this.montarDocumento(escritorioId, conferenciaId, nome, conteudo);
    } catch (erro) {
      const motivo: MotivoRejeicao =
        erro instanceof XmlRejeitadoError ? erro.motivo : 'XML_INVALIDO';
      dados = this.montarRejeitado(
        escritorioId,
        conferenciaId,
        nome,
        conteudo,
        motivo,
        hash,
      );
    }

    try {
      const criado = await this.tenant.comEscritorio(escritorioId, (tx) =>
        tx.documento.create({
          data: dados,
          select: { id: true, status: true },
        }),
      );
      return criado.status === 'processando' ? criado.id : undefined;
    } catch (erro) {
      // Chave repetida (P2002) é duplicata: descarta em silêncio, sem duplicar.
      if (
        erro instanceof Prisma.PrismaClientKnownRequestError &&
        erro.code === 'P2002'
      ) {
        return undefined;
      }
      throw erro;
    }
  }

  private montarDocumento(
    escritorioId: string,
    conferenciaId: string,
    nome: string,
    conteudo: Buffer,
  ): Prisma.DocumentoUncheckedCreateInput {
    if (conteudo.byteLength > TAMANHO_MAXIMO) {
      throw new XmlRejeitadoError('ARQUIVO_GRANDE');
    }
    const doc = extrairDocumento(conteudo);
    return {
      escritorioId,
      conferenciaId,
      nomeArquivo: nome,
      tipo: doc.tipo,
      chaveAcesso: doc.chaveAcesso,
      emitenteCnpj: doc.emitenteCnpj,
      status: 'processando',
      hash: sha256(conteudo),
      // Bytes originais em base64: preserva o encoding e permite reprocessar.
      xmlOriginal: conteudo.toString('base64'),
      dhFatoGerador: new Date(doc.dhFatoGerador),
    };
  }

  // Rejeitado não guarda conteúdo (xmlOriginal vazio). A chave é o hash: o mesmo arquivo ruim é duplicata.
  private montarRejeitado(
    escritorioId: string,
    conferenciaId: string,
    nome: string,
    conteudo: Buffer,
    motivo: MotivoRejeicao,
    hashOriginal?: string,
  ): Prisma.DocumentoUncheckedCreateInput {
    const hash = hashOriginal ?? sha256(conteudo);
    return {
      escritorioId,
      conferenciaId,
      nomeArquivo: nome,
      tipo: null,
      chaveAcesso: `REJEITADO:${hash}`,
      emitenteCnpj: null,
      status: 'rejeitado',
      motivo,
      hash,
      xmlOriginal: '',
    };
  }

  private async processarSeguro(
    escritorioId: string,
    documentoId: string,
  ): Promise<void> {
    try {
      await this.processar(escritorioId, documentoId);
    } catch (erro) {
      this.logger.error(`Documento ${documentoId} falhou: ${nomeDoErro(erro)}`);
      await this.marcarFalha(escritorioId, documentoId).catch(() => undefined);
    }
  }

  private async processar(
    escritorioId: string,
    documentoId: string,
  ): Promise<void> {
    const lido = await this.tenant.comEscritorio(escritorioId, async (tx) => {
      const doc = await tx.documento.findFirst({
        where: { id: documentoId, escritorioId, status: 'processando' },
      });
      if (!doc || !doc.xmlOriginal) return undefined;
      const extraido = extrairDocumento(Buffer.from(doc.xmlOriginal, 'base64'));
      const cliente = await tx.cliente.findUnique({
        where: {
          escritorioId_cnpj: { escritorioId, cnpj: extraido.emitenteCnpj },
        },
      });
      return { conferenciaId: doc.conferenciaId, extraido, cliente };
    });
    if (!lido) return;

    const cliente = lido.cliente
      ? {
          crt: lido.cliente.crt,
          cAtivSN: lido.cliente.cAtivSN,
          pIBSSN: lido.cliente.pIBSSN,
          pCBSSN: lido.cliente.pCBSSN,
        }
      : undefined;
    const plano = planejar(documentoId, lido.extraido, cliente);

    if (plano.tipo === 'pendente') {
      await this.gravarPlano(
        escritorioId,
        documentoId,
        lido.conferenciaId,
        lido.cliente?.id,
        {
          status: 'pendente',
          pendencia: plano.pendencia,
          itens: [],
        },
      );
      return;
    }

    if (!plano.operacao) {
      await this.gravarPlano(
        escritorioId,
        documentoId,
        lido.conferenciaId,
        lido.cliente?.id,
        {
          status: 'calculado',
          pendencia: null,
          itens: plano.semEnvio,
        },
      );
      return;
    }

    let resultado: ResultadoRtc;
    try {
      resultado = await this.calcularComTentativas(plano.operacao);
    } catch (erro) {
      // Calculadora falhou (fora do ar, contrato ou entrada): falha temporária, nunca divergência.
      this.logger.warn(
        `Cálculo do documento ${documentoId} falhou: ${nomeDoErro(erro)}`,
      );
      await this.gravarPlano(
        escritorioId,
        documentoId,
        lido.conferenciaId,
        lido.cliente?.id,
        {
          status: 'falha_temporaria',
          pendencia: null,
          itens: [],
        },
      );
      return;
    }

    // Avisos de classificação vêm depois do cálculo e fora da transação: nunca mudam o estado do item.
    const avisos = await this.avisosDeClassificacao(
      plano.enviados,
      plano.operacao.dhFatoGerador,
    );
    await this.gravarPlano(
      escritorioId,
      documentoId,
      lido.conferenciaId,
      lido.cliente?.id,
      {
        status: 'calculado',
        pendencia: null,
        itens: [
          ...plano.semEnvio,
          ...consolidarItens(
            plano.enviados,
            resultado.itens,
            lido.extraido.gruposNota,
            avisos,
          ),
        ],
        versao: {
          calculadora: resultado.calculadora,
          versao: resultado.versao,
        },
      },
    );
  }

  // Consulta best-effort: falha de qualquer tipo vira item sem aviso, nunca documento com erro.
  private async avisosDeClassificacao(
    itens: ItemRtc[],
    dhFatoGerador: string,
  ): Promise<AvisosPorItem> {
    const avisos: AvisosPorItem = {};
    const data = dhFatoGerador.slice(0, 10);
    await Promise.all(
      itens
        .filter((i) => i.cClassTrib)
        .map(async (i) => {
          try {
            const achados = await this.rtc.validarClassificacao({
              cClassTrib: i.cClassTrib,
              nbs: i.nbs,
              ncm: i.ncm,
              data,
            });
            if (achados.length > 0) avisos[i.numero] = achados;
          } catch {
            // Aviso nunca derruba o documento.
          }
        }),
    );
    return avisos;
  }

  private async calcularComTentativas(
    operacao: OperacaoRtc,
  ): Promise<ResultadoRtc> {
    for (let tentativa = 1; ; tentativa++) {
      try {
        return await this.rtc.calcular(operacao);
      } catch (erro) {
        if (
          erro instanceof RtcIndisponivelError &&
          tentativa < TENTATIVAS_CALCULO
        ) {
          await new Promise((r) => setTimeout(r, this.opcoes.esperaRetryMs));
          continue;
        }
        throw erro;
      }
    }
  }

  // Grava o resultado de um documento em transação própria, com a conferência travada.
  private async gravarPlano(
    escritorioId: string,
    documentoId: string,
    conferenciaId: string,
    clienteId: string | undefined,
    resultado: {
      status: 'pendente' | 'calculado' | 'falha_temporaria';
      pendencia: string | null;
      itens: ItemPersistido[];
      versao?: {
        calculadora: 'REGIME_REGULAR' | 'SIMPLES_NACIONAL';
        versao: string;
      };
    },
  ): Promise<void> {
    await this.tenant.comEscritorio(escritorioId, async (tx) => {
      await bloquearConferencia(tx, escritorioId, conferenciaId);
      const atual = await tx.documento.findFirst({
        where: { id: documentoId, escritorioId, status: 'processando' },
        select: { id: true },
      });
      if (!atual) return;

      // Itens só entram uma vez, na passagem que chega a 'calculado'.
      if (resultado.itens.length > 0) {
        const jaTem = await tx.conferenciaItem.count({
          where: { escritorioId, documentoId },
        });
        if (jaTem === 0) {
          await tx.conferenciaItem.createMany({
            data: resultado.itens.map((i) => ({
              escritorioId,
              conferenciaId,
              documentoId,
              ...i,
            })),
          });
        }
      }

      await tx.documento.update({
        where: { id: documentoId, escritorioId },
        data: {
          status: resultado.status,
          pendencia: resultado.pendencia,
          clienteId: clienteId ?? null,
        },
      });

      if (resultado.versao) {
        const conf = await tx.conferencia.findUniqueOrThrow({
          where: { id: conferenciaId, escritorioId },
          select: { versoes: true },
        });
        const versoes = { ...(conf.versoes as Record<string, string>) };
        versoes[resultado.versao.calculadora] = resultado.versao.versao;
        await tx.conferencia.update({
          where: { id: conferenciaId, escritorioId },
          data: { versoes },
        });
      }

      await fecharSeNecessario(tx, escritorioId, conferenciaId);
    });
  }

  private async marcarFalha(
    escritorioId: string,
    documentoId: string,
  ): Promise<void> {
    await this.tenant.comEscritorio(escritorioId, async (tx) => {
      const doc = await tx.documento.findFirst({
        where: { id: documentoId, escritorioId, status: 'processando' },
        select: { conferenciaId: true },
      });
      if (!doc) return;
      await bloquearConferencia(tx, escritorioId, doc.conferenciaId);
      await tx.documento.update({
        where: { id: documentoId, escritorioId },
        data: { status: 'falha_temporaria' },
      });
      await fecharSeNecessario(tx, escritorioId, doc.conferenciaId);
    });
  }
}
