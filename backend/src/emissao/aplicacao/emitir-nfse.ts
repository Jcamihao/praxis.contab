import { ClienteNaoEncontrado, RegimeNaoSuportado } from '../dominio/erros';
import type { DadosNota } from '../dominio/pedido';
import type { LeitorCliente } from '../dominio/portas/leitor-cliente';
import {
  exigirChaveIdempotencia,
  SolicitarEmissao,
  type ResultadoSolicitarEmissao,
} from './solicitar-emissao';

// So Simples Nacional (CRT 1) nesta versao: os outros regimes ficam para depois.
const CRT_SIMPLES_NACIONAL = 1;

export type EntradaEmitirNfse = {
  escritorioId: string;
  clienteId: string;
  chaveIdempotencia: string;
  simples: 'MEI' | 'SN';
  inscricaoMunicipal?: string;
  tomador?: DadosNota['tomador'];
  servico: DadosNota['servico'];
  competencia: string;
};

// O prestador sai do cadastro do cliente, nunca do corpo da requisicao.
export class EmitirNfse {
  constructor(
    private readonly clientes: LeitorCliente,
    private readonly solicitar: SolicitarEmissao,
  ) {}

  async executar(
    entrada: EntradaEmitirNfse,
  ): Promise<ResultadoSolicitarEmissao> {
    exigirChaveIdempotencia(entrada.chaveIdempotencia);
    const cliente = await this.clientes.obter(
      entrada.escritorioId,
      entrada.clienteId,
    );
    if (cliente === null) throw new ClienteNaoEncontrado();
    if (cliente.crt !== CRT_SIMPLES_NACIONAL) throw new RegimeNaoSuportado();

    return this.solicitar.executar({
      escritorioId: entrada.escritorioId,
      clienteId: entrada.clienteId,
      chaveIdempotencia: entrada.chaveIdempotencia,
      dados: {
        prestador: {
          cnpj: cliente.cnpj,
          municipio: cliente.municipio,
          inscricaoMunicipal: entrada.inscricaoMunicipal,
          simples: entrada.simples,
        },
        tomador: entrada.tomador,
        servico: entrada.servico,
        competencia: entrada.competencia,
      },
    });
  }
}
