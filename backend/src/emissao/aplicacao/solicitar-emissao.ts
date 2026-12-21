import { dhEmiDe } from '../dominio/dh-emi';
import { validarDps, type DadosDps } from '../dominio/dps';
import { exigirVigente } from '../dominio/certificado';
import {
  CertificadoNaoCadastrado,
  ChaveIdempotenciaInvalida,
  ClienteNaoEncontrado,
  IdempotencyKeyReutilizada,
  PrestadorDiferenteDoCliente,
} from '../dominio/erros';
import type { EstadoPedido } from '../dominio/estado-pedido';
import { corpoCanonico, type DadosNota, type Pedido } from '../dominio/pedido';
import type { CalculadorHash } from '../dominio/portas/calculador-hash';
import type { LeitorCliente } from '../dominio/portas/leitor-cliente';
import type { RepositorioCertificados } from '../dominio/portas/repositorio-certificados';
import type { RepositorioPedidos } from '../dominio/portas/repositorio-pedidos';
import type { Relogio } from '../dominio/portas/relogio';

export type EntradaSolicitarEmissao = {
  escritorioId: string;
  clienteId: string;
  chaveIdempotencia: string;
  dados: DadosNota;
};

export type ResultadoSolicitarEmissao = {
  pedidoId: string;
  estado: EstadoPedido;
  reaproveitado: boolean;
};

export type ConfigSolicitarEmissao = {
  serie: string;
  ambiente: DadosDps['ambiente'];
};

const CHAVE_IDEMPOTENCIA = /^[A-Za-z0-9_-]{1,128}$/;
const NUMERO_DE_VALIDACAO = 1;

// Primeira checagem de qualquer emissao: chave ruim e 400 antes de tocar no cliente ou no banco.
export function exigirChaveIdempotencia(chave: string): void {
  if (!CHAVE_IDEMPOTENCIA.test(chave)) throw new ChaveIdempotenciaInvalida();
}

export class SolicitarEmissao {
  constructor(
    private readonly clientes: LeitorCliente,
    private readonly certificados: RepositorioCertificados,
    private readonly pedidos: RepositorioPedidos,
    private readonly hash: CalculadorHash,
    private readonly relogio: Relogio,
    private readonly config: ConfigSolicitarEmissao,
  ) {}

  async executar(
    entrada: EntradaSolicitarEmissao,
  ): Promise<ResultadoSolicitarEmissao> {
    exigirChaveIdempotencia(entrada.chaveIdempotencia);
    const hashCorpo = this.hashDoPedido(entrada);
    const existente = await this.pedidos.obterPorChave(
      entrada.escritorioId,
      entrada.chaveIdempotencia,
    );
    if (existente !== null) return this.reaproveitar(existente, hashCorpo);

    const agora = this.relogio.agora();
    await this.exigirClienteDoPrestador(entrada);
    await this.exigirCertificadoVigente(
      entrada.escritorioId,
      entrada.clienteId,
      agora,
    );
    this.validarSemReservarNumero(entrada.dados, agora);

    const { pedido, criado } = await this.pedidos.criarComNumero({
      escritorioId: entrada.escritorioId,
      clienteId: entrada.clienteId,
      chaveIdempotencia: entrada.chaveIdempotencia,
      hashCorpo,
      dados: entrada.dados,
      serie: this.config.serie,
    });
    if (!criado) return this.reaproveitar(pedido, hashCorpo);
    return { pedidoId: pedido.id, estado: pedido.estado, reaproveitado: false };
  }

  // O hash cobre o cliente e os dados: a mesma chave para outro cliente tambem e conflito.
  private hashDoPedido(entrada: EntradaSolicitarEmissao): string {
    return this.hash.sha256(
      `${entrada.clienteId}\n${corpoCanonico(entrada.dados)}`,
    );
  }

  // Repeticao devolve o pedido ja criado, mesmo que o certificado tenha vencido depois.
  private reaproveitar(
    pedido: Pedido,
    hashCorpo: string,
  ): ResultadoSolicitarEmissao {
    if (pedido.hashCorpo !== hashCorpo) throw new IdempotencyKeyReutilizada();
    return { pedidoId: pedido.id, estado: pedido.estado, reaproveitado: true };
  }

  private async exigirClienteDoPrestador(
    entrada: EntradaSolicitarEmissao,
  ): Promise<void> {
    const cliente = await this.clientes.obter(
      entrada.escritorioId,
      entrada.clienteId,
    );
    if (cliente === null) throw new ClienteNaoEncontrado();
    if (cliente.cnpj !== entrada.dados.prestador.cnpj) {
      throw new PrestadorDiferenteDoCliente();
    }
  }

  private async exigirCertificadoVigente(
    escritorioId: string,
    clienteId: string,
    agora: Date,
  ): Promise<void> {
    const certificado = await this.certificados.obter(escritorioId, clienteId);
    if (certificado === null) throw new CertificadoNaoCadastrado();
    exigirVigente(certificado.metadados.validoAte, agora);
  }

  // Valida antes de reservar numero: dados invalidos nao queimam a sequencia.
  private validarSemReservarNumero(dados: DadosNota, agora: Date): void {
    validarDps({
      ...dados,
      serie: this.config.serie,
      numero: NUMERO_DE_VALIDACAO,
      emitidaEm: dhEmiDe(agora),
      ambiente: this.config.ambiente,
    });
  }
}
