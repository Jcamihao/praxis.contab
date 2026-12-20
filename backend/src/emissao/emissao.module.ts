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
import { ValidadorXsdNacional } from './infra/dps/validador-xsd-nacional';
import { LeitorClientePrisma } from './infra/persistencia/leitor-cliente-prisma';
import { RepositorioCertificadosPrisma } from './infra/persistencia/repositorio-certificados-prisma';
import { CertificadosController } from './http/certificados.controller';
import {
  ASSINADOR_XML,
  CIFRADOR_SEGREDO,
  CLIENTE_SEFIN,
  LEITOR_CERTIFICADO,
  LEITOR_CLIENTE,
  MONTADOR_DPS,
  PROVEDOR_CHAVE_MESTRA,
  RELOGIO,
  REPOSITORIO_CERTIFICADOS,
  VALIDADOR_XSD,
} from './tokens';
import type { ProvedorChaveMestra } from './dominio/portas/provedor-chave-mestra';
import type { CifradorSegredo } from './dominio/portas/cifrador-segredo';
import type { RepositorioCertificados } from './dominio/portas/repositorio-certificados';
import type { LeitorCertificado } from './dominio/portas/leitor-certificado';
import type { LeitorCliente } from './dominio/portas/leitor-cliente';
import type { Relogio } from './dominio/portas/relogio';
import type { MontadorDps } from './dominio/portas/montador-dps';
import type { ValidadorXsd } from './dominio/portas/validador-xsd';
import type { AssinadorXml } from './dominio/portas/assinador-xml';
import type { ClienteSefin } from './dominio/portas/cliente-sefin';

// Unica composicao do modulo: liga as implementacoes as portas. Use cases so recebem dependencias pelo construtor.
@Module({
  imports: [ModulosModule],
  controllers: [CertificadosController],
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
      inject: [TenantPrismaService],
      useFactory: (tenant: TenantPrismaService): LeitorCliente =>
        new LeitorClientePrisma(tenant),
    },
    {
      provide: MONTADOR_DPS,
      useFactory: (): MontadorDps => new MontadorDpsNacional(),
    },
    {
      provide: VALIDADOR_XSD,
      useFactory: (): ValidadorXsd => new ValidadorXsdNacional(),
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
  ],
})
export class EmissaoModule {}
