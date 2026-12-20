import { randomBytes } from 'crypto';
import { SignedXml } from 'xml-crypto';
import { gerarPfx } from '../../../../test/apoio/certificado-teste';
import { dadosDpsMei } from '../../../../test/apoio/dados-dps';
import {
  AssinaturaFalhou,
  CertificadoNaoCadastrado,
} from '../../dominio/erros';
import type {
  CofreCertificados,
  MaterialCertificado,
} from '../certificados/cofre-certificados';
import {
  AssinadorXmlDsig,
  CONFIG_ASSINATURA_PADRAO,
  type ConfigAssinatura,
} from './assinador-xmldsig';
import { MontadorDpsNacional } from './montador-dps-nacional';
import { ValidadorXsdNacional } from './validador-xsd-nacional';

jest.setTimeout(60000);

const SENHA = 'senha-de-teste-123';
const CNPJ = '12345678000195';
const ESCRITORIO = 'escritorio-1';
const CLIENTE = 'cliente-1';
const CONFIG_SHA1: ConfigAssinatura = {
  assinatura: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1',
  digest: 'http://www.w3.org/2000/09/xmldsig#sha1',
  canonicalizacao: 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315',
};

function cofreCom(pfx: Buffer, senha = SENHA) {
  const limpar = jest.fn(() => pfx.fill(0));
  const material: MaterialCertificado = { pfx, senha, limpar };
  const cofre: CofreCertificados = { abrir: () => Promise.resolve(material) };
  return { cofre, limpar };
}

function dpsSemAssinatura(): string {
  return new MontadorDpsNacional().montar(dadosDpsMei());
}

function idDoInfDps(xml: string): string {
  return /<infDPS Id="([^"]+)"/.exec(xml)?.[1] ?? '';
}

function assinaturaDe(xml: string): string {
  const assinatura = /<Signature xmlns[\s\S]*?<\/Signature>/.exec(xml);
  if (assinatura === null) throw new Error('sem Signature no XML de teste');
  return assinatura[0];
}

function certificadoDoKeyInfo(xml: string): string {
  const base64 =
    /<X509Certificate>([^<]*)<\/X509Certificate>/.exec(xml)?.[1] ?? '';
  return `-----BEGIN CERTIFICATE-----\n${base64}\n-----END CERTIFICATE-----`;
}

function verifica(xml: string): boolean {
  try {
    const sig = new SignedXml({ publicCert: certificadoDoKeyInfo(xml) });
    sig.loadSignature(assinaturaDe(xml));
    return sig.checkSignature(xml);
  } catch {
    // xml-crypto lanca quando o SignatureValue nao e base64 valido: conta como nao verificada.
    return false;
  }
}

function trocaUm(xml: string, de: RegExp, para: string): string {
  const trocado = xml.replace(de, para);
  if (trocado === xml) throw new Error('trecho de troca nao achado');
  return trocado;
}

async function assinarComPadrao(): Promise<string> {
  const { cofre } = cofreCom(gerarPfx({ senha: SENHA, cnpj: CNPJ }));
  return new AssinadorXmlDsig(cofre).assinar(
    dpsSemAssinatura(),
    ESCRITORIO,
    CLIENTE,
  );
}

describe('AssinadorXmlDsig', () => {
  describe('assinatura', () => {
    it('verifica com a chave publica do certificado do KeyInfo', async () => {
      const xml = await assinarComPadrao();

      expect(verifica(xml)).toBe(true);
    });

    it('alterar um byte do conteudo de infDPS invalida a assinatura', async () => {
      const xml = await assinarComPadrao();

      const adulterado = trocaUm(
        xml,
        /<vServ>100\.00<\/vServ>/,
        '<vServ>100.01</vServ>',
      );

      expect(verifica(adulterado)).toBe(false);
    });

    it('alterar o DigestValue invalida a assinatura', async () => {
      const xml = await assinarComPadrao();

      const adulterado = trocaUm(
        xml,
        /<DigestValue>[^<]+<\/DigestValue>/,
        `<DigestValue>${'A'.repeat(44)}</DigestValue>`,
      );

      expect(verifica(adulterado)).toBe(false);
    });

    it('alterar o SignatureValue invalida a assinatura', async () => {
      const xml = await assinarComPadrao();

      const adulterado = trocaUm(
        xml,
        /<SignatureValue>[^<]+<\/SignatureValue>/,
        `<SignatureValue>${'A'.repeat(344)}</SignatureValue>`,
      );

      expect(verifica(adulterado)).toBe(false);
    });
  });

  describe('estrutura', () => {
    it('Signature e irma de infDPS, logo depois dele, sem prefixo de namespace', async () => {
      const xml = await assinarComPadrao();

      expect(xml).toMatch(
        /<\/infDPS><Signature xmlns="http:\/\/www\.w3\.org\/2000\/09\/xmldsig#">/,
      );
      expect(xml).toMatch(/<\/Signature><\/DPS>$/);
      expect(xml).not.toContain('ds:');
    });

    it('Reference aponta para #Id do infDPS com os transforms e algoritmos padrao', async () => {
      const dps = dpsSemAssinatura();
      const xml = await assinarComPadrao();

      expect(xml).toContain(`URI="#${idDoInfDps(dps)}"`);
      expect(xml).toContain('xmldsig#enveloped-signature');
      expect(xml).toContain(CONFIG_ASSINATURA_PADRAO.canonicalizacao);
      expect(xml).toContain(CONFIG_ASSINATURA_PADRAO.assinatura);
      expect(xml).toContain(CONFIG_ASSINATURA_PADRAO.digest);
      expect(xml).toContain('http://www.w3.org/2001/10/xml-exc-c14n#');
      expect(xml).toContain(
        'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
      );
      expect(xml).toContain('http://www.w3.org/2001/04/xmlenc#sha256');
    });

    it('KeyInfo traz o certificado X509 do titular em base64 sem quebra de linha', async () => {
      const xml = await assinarComPadrao();
      const certificado = /<X509Certificate>([^<]*)<\/X509Certificate>/.exec(
        xml,
      );

      expect(certificado?.[1]).toBeTruthy();
      expect(certificado?.[1]).not.toMatch(/[\r\n]/);
    });

    it('config sha1 e c14n 1.0 produz os URIs correspondentes', async () => {
      const { cofre } = cofreCom(gerarPfx({ senha: SENHA, cnpj: CNPJ }));

      const xml = await new AssinadorXmlDsig(cofre, CONFIG_SHA1).assinar(
        dpsSemAssinatura(),
        ESCRITORIO,
        CLIENTE,
      );

      expect(xml).toContain('http://www.w3.org/2000/09/xmldsig#rsa-sha1');
      expect(xml).toContain('http://www.w3.org/2000/09/xmldsig#sha1');
      expect(xml).toContain('http://www.w3.org/TR/2001/REC-xml-c14n-20010315');
      expect(xml).not.toContain('xml-exc-c14n#');
    });

    it('XML assinado com a DPS do montador passa no XSD oficial', async () => {
      const xml = await assinarComPadrao();

      await expect(
        new ValidadorXsdNacional().validar(xml),
      ).resolves.toBeUndefined();
    });
  });

  describe('material do certificado', () => {
    it('limpa o PFX ao assinar com sucesso', async () => {
      const pfx = gerarPfx({ senha: SENHA, cnpj: CNPJ });
      const { cofre, limpar } = cofreCom(pfx);

      await new AssinadorXmlDsig(cofre).assinar(
        dpsSemAssinatura(),
        ESCRITORIO,
        CLIENTE,
      );

      expect(limpar).toHaveBeenCalledTimes(1);
      expect(pfx.every((byte) => byte === 0)).toBe(true);
    });

    it('limpa o PFX quando o arquivo esta corrompido e vira AssinaturaFalhou', async () => {
      const pfx = randomBytes(256);
      const { cofre, limpar } = cofreCom(pfx);

      await expect(
        new AssinadorXmlDsig(cofre).assinar(
          dpsSemAssinatura(),
          ESCRITORIO,
          CLIENTE,
        ),
      ).rejects.toBeInstanceOf(AssinaturaFalhou);
      expect(limpar).toHaveBeenCalledTimes(1);
      expect(pfx.every((byte) => byte === 0)).toBe(true);
    });

    it('limpa o PFX quando a senha esta errada', async () => {
      const pfx = gerarPfx({ senha: SENHA, cnpj: CNPJ });
      const { cofre, limpar } = cofreCom(pfx, 'outra-senha');

      await expect(
        new AssinadorXmlDsig(cofre).assinar(
          dpsSemAssinatura(),
          ESCRITORIO,
          CLIENTE,
        ),
      ).rejects.toBeInstanceOf(AssinaturaFalhou);
      expect(limpar).toHaveBeenCalledTimes(1);
      expect(pfx.every((byte) => byte === 0)).toBe(true);
    });

    it('falha nao vaza senha, trecho de chave nem PRIVATE KEY na mensagem ou na stack', async () => {
      const senhaVazada = 'SENHA-SECRETA-XYZ-987';
      const { cofre } = cofreCom(
        gerarPfx({ senha: SENHA, cnpj: CNPJ }),
        senhaVazada,
      );

      const erro = await new AssinadorXmlDsig(cofre)
        .assinar(dpsSemAssinatura(), ESCRITORIO, CLIENTE)
        .catch((e: unknown) => e as Error);

      const texto = `${(erro as Error).message}\n${(erro as Error).stack ?? ''}`;
      expect(erro).toBeInstanceOf(AssinaturaFalhou);
      expect((erro as Error).message).toBe('Falha ao assinar a DPS');
      expect((erro as Error).cause).toBeUndefined();
      expect(texto).not.toContain(senhaVazada);
      expect(texto).not.toContain('PRIVATE KEY');
      expect(texto).not.toContain('BEGIN');
    });

    it('CertificadoNaoCadastrado do cofre passa sem trocar de tipo', async () => {
      const cofre: CofreCertificados = {
        abrir: () => Promise.reject(new CertificadoNaoCadastrado()),
      };

      await expect(
        new AssinadorXmlDsig(cofre).assinar(
          dpsSemAssinatura(),
          ESCRITORIO,
          CLIENTE,
        ),
      ).rejects.toBeInstanceOf(CertificadoNaoCadastrado);
    });
  });

  describe('XML hostil', () => {
    const hostis: Array<[string, (xml: string) => string]> = [
      [
        'com DOCTYPE e entidade',
        (x) => x.replace('<DPS', '<!DOCTYPE DPS [<!ENTITY e "A">]><DPS'),
      ],
      ['com comentario', (x) => x.replace('<DPS', '<!-- c --><DPS')],
      ['com CDATA', (x) => x.replace('<tpAmb>', '<tpAmb><![CDATA[2]]>')],
      [
        'com dois infDPS',
        (x) =>
          x.replace(
            '<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02">',
            '$&<infDPS Id="isca"><a/></infDPS>',
          ),
      ],
    ];
    it.each(hostis)(
      '%s vira AssinaturaFalhou sem abrir o cofre',
      async (_nome, deforma) => {
        const abrir = jest.fn();
        const xml = deforma(dpsSemAssinatura());

        await expect(
          new AssinadorXmlDsig({ abrir }).assinar(xml, ESCRITORIO, CLIENTE),
        ).rejects.toBeInstanceOf(AssinaturaFalhou);
        expect(abrir).not.toHaveBeenCalled();
      },
    );

    it('so repassa escritorio e cliente ao cofre', async () => {
      const pfx = gerarPfx({ senha: SENHA, cnpj: CNPJ });
      const abrir = jest.fn(() =>
        Promise.resolve({ pfx, senha: SENHA, limpar: () => pfx.fill(0) }),
      );

      await new AssinadorXmlDsig({ abrir }).assinar(
        dpsSemAssinatura(),
        ESCRITORIO,
        CLIENTE,
      );

      expect(abrir).toHaveBeenCalledWith(ESCRITORIO, CLIENTE);
    });
  });

  it('XML sem Id no infDPS vira AssinaturaFalhou', async () => {
    const { cofre } = cofreCom(gerarPfx({ senha: SENHA, cnpj: CNPJ }));
    const semId = dpsSemAssinatura().replace(/ Id="[^"]+"/, '');

    await expect(
      new AssinadorXmlDsig(cofre).assinar(semId, ESCRITORIO, CLIENTE),
    ).rejects.toBeInstanceOf(AssinaturaFalhou);
  });
});
