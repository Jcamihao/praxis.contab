import { SignedXml } from 'xml-crypto';
import { gerarPfx } from '../../../../test/apoio/certificado-teste';
import { CancelamentoInvalido } from '../../dominio/cancelamento';
import type { DadosEventoCancelamento } from '../../dominio/cancelamento';
import { CofreCertificados } from '../certificados/cofre-certificados';
import { AssinadorXmlDsig } from './assinador-xmldsig';
import {
  idPedRegEvento,
  MontadorEventoCancelamentoNacional,
} from './montador-evento-cancelamento';
import { ESQUEMA_EVENTO, ValidadorXsdNacional } from './validador-xsd-nacional';

jest.setTimeout(60_000);

const SENHA = 'senha-de-teste-123';
const CNPJ_CERTIFICADO = '12345678000195';
const CHAVE = `${'0'.repeat(45)}ABCD9`;

function dados(
  sobrescrito: Partial<DadosEventoCancelamento> = {},
): DadosEventoCancelamento {
  return {
    chaveAcesso: CHAVE,
    ambiente: 'PRODUCAO_RESTRITA',
    cnpjPrestador: '12345678000195',
    motivoCodigo: '2',
    justificativa: 'Servico nao prestado, pedido retirado pelo tomador',
    geradoEm: '2026-12-22T12:00:00-03:00',
    ...sobrescrito,
  };
}

function montar(sobrescrito: Partial<DadosEventoCancelamento> = {}): string {
  return new MontadorEventoCancelamentoNacional().montar(dados(sobrescrito));
}

describe('MontadorEventoCancelamentoNacional', () => {
  it('monta o pedRegEvento 101101 com o Id de 59 posicoes', () => {
    const xml = montar();

    expect(xml).toContain(
      '<pedRegEvento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02">',
    );
    expect(xml).toContain(`<infPedReg Id="PRE${CHAVE}101101">`);
    expect(idPedRegEvento(CHAVE)).toHaveLength(59);
  });

  it('traz tpAmb, verAplic, dhEvento, CNPJAutor, chNFSe e o grupo e101101', () => {
    const xml = montar();

    expect(xml).toContain('<tpAmb>2</tpAmb>');
    expect(xml).toContain('<dhEvento>2026-12-22T12:00:00-03:00</dhEvento>');
    expect(xml).toContain('<CNPJAutor>12345678000195</CNPJAutor>');
    expect(xml).toContain(`<chNFSe>${CHAVE}</chNFSe>`);
    expect(xml).toContain('<e101101>');
    expect(xml).toContain('<xDesc>Cancelamento de NFS-e</xDesc>');
    expect(xml).toContain('<cMotivo>2</cMotivo>');
  });

  it('tpAmb 1 na producao', () => {
    expect(montar({ ambiente: 'PRODUCAO' })).toContain('<tpAmb>1</tpAmb>');
  });

  it('escapa a justificativa: nunca gera XML quebrado', () => {
    const xml = montar({
      justificativa: 'Erro <crasso> & "aspas" na emissao da nota fiscal',
    });

    expect(xml).toContain(
      '<xMotivo>Erro &lt;crasso&gt; &amp; "aspas" na emissao da nota fiscal</xMotivo>',
    );
  });

  it('recusa dados invalidos antes de montar (nunca envia XML torto)', () => {
    expect(() => montar({ chaveAcesso: 'curta' })).toThrow(
      CancelamentoInvalido,
    );
    expect(() => montar({ motivoCodigo: '3' as never })).toThrow(
      CancelamentoInvalido,
    );
  });

  it('o XML passa no XSD pedRegEvento_v1.02 oficial', async () => {
    await new ValidadorXsdNacional(ESQUEMA_EVENTO).validar(montar());
  });

  it('assinado pelo AssinadorXmlDsig: Signature depois do infPedReg, vale no XSD', async () => {
    const pfx = gerarPfx({ senha: SENHA, cnpj: CNPJ_CERTIFICADO });
    const cofre: CofreCertificados = {
      abrir: () =>
        Promise.resolve({
          pfx,
          senha: SENHA,
          limpar: () => pfx.fill(0),
        }),
    };

    const assinado = await new AssinadorXmlDsig(cofre).assinar(
      montar(),
      'escritorio-1',
      'cliente-1',
    );

    const posInf = assinado.indexOf('</infPedReg>');
    const posSig = assinado.indexOf('<Signature');
    expect(posSig).toBeGreaterThan(posInf);
    expect(verifica(assinado)).toBe(true);
    await new ValidadorXsdNacional(ESQUEMA_EVENTO).validar(assinado);
  });
});

function certificadoDoKeyInfo(xml: string): string {
  const base64 =
    /<X509Certificate>([^<]*)<\/X509Certificate>/.exec(xml)?.[1] ?? '';
  return `-----BEGIN CERTIFICATE-----\n${base64}\n-----END CERTIFICATE-----`;
}

function assinaturaDe(xml: string): string {
  const assinatura = /<Signature xmlns[\s\S]*?<\/Signature>/.exec(xml);
  if (assinatura === null) throw new Error('sem Signature no XML de teste');
  return assinatura[0];
}

function verifica(xml: string): boolean {
  try {
    const sig = new SignedXml({ publicCert: certificadoDoKeyInfo(xml) });
    sig.loadSignature(assinaturaDe(xml));
    return sig.checkSignature(xml);
  } catch {
    return false;
  }
}
