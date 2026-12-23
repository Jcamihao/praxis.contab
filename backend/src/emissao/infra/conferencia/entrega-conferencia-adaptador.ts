import { Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConferenciaService, extrairDocumento } from '../../../conferencia';
import type {
  EntregaConferencia,
  EntregaNotaAutorizada,
} from '../../dominio/portas/entrega-conferencia';

// So a interface publica do modulo conferencia (index.ts). O caminho e o do upload: a
// Conferencia decide cliente, status e duplicata; a chave unica do banco e a garantia final.
type ConferenciaPublica = Pick<ConferenciaService, 'criar' | 'chaveJaRecebida'>;

// Falha transitoria da Conferencia tem nova tentativa aqui, com atraso crescente (ate ~7,5 h).
// Passou disso, fica logado: a nota segue autenticada e o upload do XML e o caminho de recuperação.
const ATRASOS_REENTREGA_MS = [30_000, 120_000, 600_000, 3_600_000, 21_600_000];

// So nome da classe do erro vai para log: a mensagem pode ecoar dado do cliente.
const nomeDoErro = (erro: unknown): string =>
  erro instanceof Error ? erro.name : typeof erro;

export class EntregaConferenciaAdaptador
  implements EntregaConferencia, OnModuleDestroy
{
  private readonly logger = new Logger(EntregaConferenciaAdaptador.name);
  private readonly temporizadores = new Set<NodeJS.Timeout>();

  constructor(private readonly conferencia: ConferenciaPublica) {}

  onModuleDestroy(): void {
    for (const temporizador of this.temporizadores) clearTimeout(temporizador);
    this.temporizadores.clear();
  }

  async entregar(nota: EntregaNotaAutorizada): Promise<void> {
    const xml = Buffer.from(nota.xmlAutorizado, 'utf8');
    let chaveAcesso: string;
    try {
      chaveAcesso = extrairDocumento(xml).chaveAcesso;
    } catch (erro) {
      // Falha deterministica: nova tentativa nao conserta. Nada vai para a Conferencia.
      this.logger.error(
        `XML autorizado ilegivel na entrega do escritorio ${nota.escritorioId}: ${nomeDoErro(erro)}`,
      );
      throw erro;
    }
    await this.tentar(nota, chaveAcesso, xml, 0);
  }

  // Primeira tentativa roda no passo do worker; as seguintes, em segundo plano com atraso.
  // Nunca lanca para fora: a entrega e o ultimo passo depois do commit da autorizacao.
  private async tentar(
    nota: EntregaNotaAutorizada,
    chaveAcesso: string,
    xml: Buffer,
    tentativa: number,
  ): Promise<void> {
    try {
      if (
        await this.conferencia.chaveJaRecebida(nota.escritorioId, chaveAcesso)
      )
        return;
      await this.conferencia.criar(nota.escritorioId, [
        { nome: `nfse-${chaveAcesso}.xml`, conteudo: xml },
      ]);
    } catch (erro) {
      const atrasoMs = ATRASOS_REENTREGA_MS[tentativa];
      if (atrasoMs === undefined) {
        this.logger.error(
          `Entrega da nota ao escritorio ${nota.escritorioId} esgotou as tentativas: ${nomeDoErro(erro)}`,
        );
        return;
      }
      const temporizador = setTimeout(() => {
        this.temporizadores.delete(temporizador);
        void this.tentar(nota, chaveAcesso, xml, tentativa + 1);
      }, atrasoMs);
      temporizador.unref();
      this.temporizadores.add(temporizador);
    }
  }
}
