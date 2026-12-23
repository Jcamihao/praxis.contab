import { Module } from '@nestjs/common';
import { validarEnv } from '../env';
import { ModulosModule } from '../modulos';
import { TenantPrismaService } from '../prisma';
import { CadastrarCertificado } from './aplicacao/cadastrar-certificado';
import { ConsultarCertificado } from './aplicacao/consultar-certificado';
import { CifradorEnvelope } from './infra/chaves/cifrador-envelope';
import { ChaveMestraEnv } from './infra/chaves/chave-mestra-env';
import {
  CofreCertificadosCifrado,
  type CofreCertificados,
} from './infra/certificados/cofre-certificados';
import { LeitorPfx } from './infra/certificados/leitor-pfx';
import { AssinadorXmlDsig } from './infra/dps/assinador-xmldsig';
import { ClienteSefinHttp } from './infra/sefin/cliente-sefin-http';
import { lerCaSefin } from './infra/sefin/ler-ca-sefin';
import { ClienteSefinNaoConfigurado } from './infra/sefin/cliente-sefin-nao-configurado';
import { MontadorDpsNacional } from './infra/dps/montador-dps-nacional';
import { MontadorEventoCancelamentoNacional } from './infra/dps/montador-evento-cancelamento';
import {
  ESQUEMA_EVENTO,
  ValidadorXsdNacional,
} from './infra/dps/validador-xsd-nacional';
import {
  ClientesService,
  ConferenciaModule,
  ConferenciaService,
} from '../conferencia';
import { LeitorClienteConferencia } from './infra/conferencia/leitor-cliente-conferencia';
import { EntregaConferenciaAdaptador } from './infra/conferencia/entrega-conferencia-adaptador';
import { ConsultarEmissao } from './aplicacao/consultar-emissao';
import { BaixarDocumento } from './aplicacao/baixar-documento';
import { EmitirNfse } from './aplicacao/emitir-nfse';
import { GeradorPdfDanfse } from './infra/documentos/gerador-pdf-danfse';
import { RepositorioDocumentosPrisma } from './infra/documentos/repositorio-documentos-prisma';
import { EmissoesController } from './http/emissoes.controller';
import { RepositorioCertificadosPrisma } from './infra/persistencia/repositorio-certificados-prisma';
import { RepositorioPedidosPrisma } from './infra/persistencia/repositorio-pedidos-prisma';
import { CalculadorHashSha256 } from './infra/hash/calculador-hash-sha256';
import { SolicitarEmissao } from './aplicacao/solicitar-emissao';
import { SolicitarCancelamento } from './aplicacao/solicitar-cancelamento';
import { ProcessarPedido } from './aplicacao/processar-pedido';
import { LacoEmissao } from './infra/worker/laco-emissao';
import { CertificadosController } from './http/certificados.controller';
import {
  ASSINADOR_XML,
  CIFRADOR_SEGREDO,
  CALCULADOR_HASH,
  CLIENTE_SEFIN,
  ENTREGA_CONFERENCIA,
  GERADOR_PDF,
  LEITOR_CERTIFICADO,
  LEITOR_CLIENTE,
  MONTADOR_DPS,
  MONTADOR_EVENTO,
  PROVEDOR_CHAVE_MESTRA,
  RELOGIO,
  REPOSITORIO_CERTIFICADOS,
  REPOSITORIO_DOCUMENTOS,
  REPOSITORIO_PEDIDOS,
  VALIDADOR_XSD,
  VALIDADOR_XSD_EVENTO,
} from './tokens';
import type { ProvedorChaveMestra } from './dominio/portas/provedor-chave-mestra';
import type { CifradorSegredo } from './dominio/portas/cifrador-segredo';
import type { RepositorioCertificados } from './dominio/portas/repositorio-certificados';
import type { LeitorCertificado } from './dominio/portas/leitor-certificado';
import type { LeitorCliente } from './dominio/portas/leitor-cliente';
import type { Relogio } from './dominio/portas/relogio';
import type { MontadorDps } from './dominio/portas/montador-dps';
import type { MontadorEventoCancelamento } from './dominio/portas/montador-evento';
import type { ValidadorXsd } from './dominio/portas/validador-xsd';
import type { AssinadorXml } from './dominio/portas/assinador-xml';
import type { ClienteSefin } from './dominio/portas/cliente-sefin';
import type { EntregaConferencia } from './dominio/portas/entrega-conferencia';
import type { CalculadorHash } from './dominio/portas/calculador-hash';
import type { RepositorioDocumentos } from './dominio/portas/repositorio-documentos';
import type { GeradorPdf } from './dominio/portas/gerador-pdf';
import type { RepositorioPedidos } from './dominio/portas/repositorio-pedidos';

// Lease: tempo que um worker tem para processar um pedido reivindicado antes de outro poder pega-lo.
const LEASE_REIVINDICACAO_MS = 120_000;
// Pior caso do envio: timeout 30 s x 3 chamadas + 2 esperas de 429 de ate 30 s = 150 s. 300 s tem folga.
const BLOQUEIO_ENVIO_MS = 300_000;
const MAXIMO_TENTATIVAS_LOCAIS = 5;
const SERIE_DPS = '1';

function ambienteConfigurado(): 'PRODUCAO' | 'PRODUCAO_RESTRITA' {
  return validarEnv().EMISSAO_AMBIENTE ?? 'PRODUCAO_RESTRITA';
}

// Unica composicao do modulo: liga as implementacoes as portas. Use cases so recebem dependencias pelo construtor.
@Module({
  imports: [ModulosModule, ConferenciaModule],
  controllers: [CertificadosController, EmissoesController],
  providers: [
    {
      provide: PROVEDOR_CHAVE_MESTRA,
      useFactory: (): ProvedorChaveMestra =>
        new ChaveMestraEnv(validarEnv().EMISSAO_CHAVE_MESTRA),
    },
    {
      provide: CIFRADOR_SEGREDO,
      inject: [PROVEDOR_CHAVE_MESTRA],
      useFactory: (provedor: ProvedorChaveMestra): CifradorSegredo =>
        new CifradorEnvelope(provedor),
    },
    {
      provide: LEITOR_CERTIFICADO,
      useFactory: (): LeitorCertificado => new LeitorPfx(),
    },
    {
      provide: REPOSITORIO_CERTIFICADOS,
      inject: [TenantPrismaService],
      useFactory: (tenant: TenantPrismaService): RepositorioCertificados =>
        new RepositorioCertificadosPrisma(tenant),
    },
    {
      provide: LEITOR_CLIENTE,
      inject: [ClientesService],
      useFactory: (clientes: ClientesService): LeitorCliente =>
        new LeitorClienteConferencia(clientes),
    },
    {
      provide: MONTADOR_DPS,
      useFactory: (): MontadorDps => new MontadorDpsNacional(),
    },
    {
      provide: MONTADOR_EVENTO,
      useFactory: (): MontadorEventoCancelamento =>
        new MontadorEventoCancelamentoNacional(),
    },
    {
      provide: VALIDADOR_XSD,
      useFactory: (): ValidadorXsd => new ValidadorXsdNacional(),
    },
    {
      // Mesmo validador, esquema do evento: a assinatura de eventos usa o mesmo caminho.
      provide: VALIDADOR_XSD_EVENTO,
      useFactory: (): ValidadorXsd => new ValidadorXsdNacional(ESQUEMA_EVENTO),
    },
    {
      provide: RELOGIO,
      useFactory: (): Relogio => ({ agora: () => new Date() }),
    },
    {
      provide: CadastrarCertificado,
      inject: [
        LEITOR_CERTIFICADO,
        REPOSITORIO_CERTIFICADOS,
        CIFRADOR_SEGREDO,
        RELOGIO,
      ],
      useFactory: (
        leitor: LeitorCertificado,
        repositorio: RepositorioCertificados,
        cifrador: CifradorSegredo,
        relogio: Relogio,
      ) => new CadastrarCertificado(leitor, repositorio, cifrador, relogio),
    },
    {
      provide: ConsultarCertificado,
      inject: [REPOSITORIO_CERTIFICADOS],
      useFactory: (repositorio: RepositorioCertificados) =>
        new ConsultarCertificado(repositorio),
    },
    {
      provide: CofreCertificadosCifrado,
      inject: [REPOSITORIO_CERTIFICADOS, CIFRADOR_SEGREDO],
      useFactory: (
        repositorio: RepositorioCertificados,
        cifrador: CifradorSegredo,
      ) => new CofreCertificadosCifrado(repositorio, cifrador),
    },
    {
      provide: ASSINADOR_XML,
      inject: [CofreCertificadosCifrado],
      useFactory: (cofre: CofreCertificados): AssinadorXml =>
        new AssinadorXmlDsig(cofre),
    },
    {
      provide: CLIENTE_SEFIN,
      inject: [CofreCertificadosCifrado],
      useFactory: (cofre: CofreCertificados): ClienteSefin => {
        const { EMISSAO_SEFIN_URL: baseUrl, EMISSAO_SEFIN_CA: caminhoCa } =
          validarEnv();
        if (baseUrl === undefined) return new ClienteSefinNaoConfigurado();
        const ca = caminhoCa === undefined ? undefined : lerCaSefin(caminhoCa);
        return new ClienteSefinHttp(cofre, { baseUrl, ca });
      },
    },
    {
      provide: CALCULADOR_HASH,
      useFactory: (): CalculadorHash => new CalculadorHashSha256(),
    },
    {
      provide: REPOSITORIO_PEDIDOS,
      inject: [TenantPrismaService],
      useFactory: (tenant: TenantPrismaService): RepositorioPedidos =>
        new RepositorioPedidosPrisma(tenant, LEASE_REIVINDICACAO_MS),
    },
    {
      provide: SolicitarEmissao,
      inject: [
        LEITOR_CLIENTE,
        REPOSITORIO_CERTIFICADOS,
        REPOSITORIO_PEDIDOS,
        CALCULADOR_HASH,
        RELOGIO,
      ],
      useFactory: (
        clientes: LeitorCliente,
        certificados: RepositorioCertificados,
        pedidos: RepositorioPedidos,
        hash: CalculadorHash,
        relogio: Relogio,
      ) =>
        new SolicitarEmissao(clientes, certificados, pedidos, hash, relogio, {
          serie: SERIE_DPS,
          ambiente: ambienteConfigurado(),
        }),
    },
    {
      provide: EmitirNfse,
      inject: [LEITOR_CLIENTE, SolicitarEmissao],
      useFactory: (clientes: LeitorCliente, solicitar: SolicitarEmissao) =>
        new EmitirNfse(clientes, solicitar),
    },
    {
      // Prazo ausente = a Sefin decide (E0822); so limita localmente se a env for definida.
      provide: SolicitarCancelamento,
      inject: [REPOSITORIO_PEDIDOS, CALCULADOR_HASH, RELOGIO],
      useFactory: (
        pedidos: RepositorioPedidos,
        hash: CalculadorHash,
        relogio: Relogio,
      ) =>
        new SolicitarCancelamento(pedidos, hash, relogio, {
          prazoDias: validarEnv().EMISSAO_PRAZO_CANCELAMENTO_DIAS ?? null,
        }),
    },
    {
      provide: ConsultarEmissao,
      inject: [REPOSITORIO_PEDIDOS],
      useFactory: (pedidos: RepositorioPedidos) =>
        new ConsultarEmissao(pedidos),
    },
    {
      provide: REPOSITORIO_DOCUMENTOS,
      inject: [TenantPrismaService],
      useFactory: (tenant: TenantPrismaService): RepositorioDocumentos =>
        new RepositorioDocumentosPrisma(tenant),
    },
    {
      // Url ausente e permitido: o gerador so falha (503) quando alguem pede PDF.
      provide: GERADOR_PDF,
      useFactory: (): GeradorPdf =>
        new GeradorPdfDanfse(validarEnv().EMISSAO_DANFSE_URL),
    },
    {
      provide: BaixarDocumento,
      inject: [REPOSITORIO_PEDIDOS, REPOSITORIO_DOCUMENTOS, GERADOR_PDF],
      useFactory: (
        pedidos: RepositorioPedidos,
        documentos: RepositorioDocumentos,
        gerador: GeradorPdf,
      ) => new BaixarDocumento(pedidos, documentos, gerador),
    },
    {
      // Entrega da nota autorizada: o adaptador usa so a interface publica da Conferencia.
      provide: ENTREGA_CONFERENCIA,
      inject: [ConferenciaService],
      useFactory: (conferencia: ConferenciaService): EntregaConferencia =>
        new EntregaConferenciaAdaptador(conferencia),
    },
    {
      provide: ProcessarPedido,
      inject: [
        REPOSITORIO_PEDIDOS,
        MONTADOR_DPS,
        MONTADOR_EVENTO,
        VALIDADOR_XSD,
        VALIDADOR_XSD_EVENTO,
        ASSINADOR_XML,
        CLIENTE_SEFIN,
        RELOGIO,
        ENTREGA_CONFERENCIA,
      ],
      useFactory: (
        pedidos: RepositorioPedidos,
        montador: MontadorDps,
        montadorEvento: MontadorEventoCancelamento,
        validador: ValidadorXsd,
        validadorEvento: ValidadorXsd,
        assinador: AssinadorXml,
        sefin: ClienteSefin,
        relogio: Relogio,
        entrega: EntregaConferencia,
      ) =>
        new ProcessarPedido(
          pedidos,
          montador,
          montadorEvento,
          validador,
          validadorEvento,
          assinador,
          sefin,
          relogio,
          entrega,
          {
            ambiente: ambienteConfigurado(),
            bloqueioMs: BLOQUEIO_ENVIO_MS,
            maximoTentativasLocais: MAXIMO_TENTATIVAS_LOCAIS,
          },
        ),
    },
    {
      provide: LacoEmissao,
      inject: [REPOSITORIO_PEDIDOS, ProcessarPedido, RELOGIO],
      useFactory: (
        pedidos: RepositorioPedidos,
        processar: ProcessarPedido,
        relogio: Relogio,
      ) => {
        const intervalo = validarEnv().EMISSAO_WORKER_INTERVALO_MS;
        return new LacoEmissao(pedidos, processar, relogio, {
          ligado: intervalo !== undefined,
          intervaloMs: intervalo ?? 0,
        });
      },
    },
  ],
})
export class EmissaoModule {}
