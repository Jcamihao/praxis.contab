import { gunzipSync, gzipSync } from 'zlib';
import {
  ChaveAcessoInvalida,
  LIMITE_XML_BYTES,
  MAX_MOTIVO,
  MAX_MOTIVOS,
  RespostaIlegivel,
  codificarXml,
  decodificarXml,
  interpretarRespostaEnvio,
  interpretarRespostaEvento,
  lerChaveDps,
  lerXmlNfse,
  lerXmlsDeEvento,
  eventoCancelamentoConfirmado,
  montarCorpoEnvio,
  montarCorpoEvento,
  validarChaveAcesso,
} from './protocolo-sefin';

const CHAVE = '1234567890ABCDEFGHIJ'.repeat(2) + '1234567890';
const XML = '<DPS versao="1.00"><infDPS Id="DPS1"/></DPS>';

describe('protocolo sefin: codificacao GZip + Base64', () => {
  it('ida e volta devolve o XML original', () => {
    expect(decodificarXml(codificarXml(XML))).toBe(XML);
  });

  it('codifica em gzip e base64 de verdade', () => {
    const bruto = Buffer.from(codificarXml(XML), 'base64');
    expect(gunzipSync(bruto).toString('utf8')).toBe(XML);
  });

  it('saida descomprimida acima de 5 MB vira resposta ilegivel', () => {
    const grande = 'a'.repeat(LIMITE_XML_BYTES + 1);
    const b64 = gzipSync(Buffer.from(grande)).toString('base64');
    expect(() => decodificarXml(b64)).toThrow(RespostaIlegivel);
  });

  it('conteudo que nao e gzip vira resposta ilegivel', () => {
    const b64 = Buffer.from('nao e gzip').toString('base64');
    expect(() => decodificarXml(b64)).toThrow(RespostaIlegivel);
  });

  it('base64 malformado vira resposta ilegivel', () => {
    expect(() => decodificarXml('%%%not-base64%%%')).toThrow(RespostaIlegivel);
  });

  it('corpo de envio usa o campo dpsXmlGZipB64', () => {
    const corpo = montarCorpoEnvio(XML);
    expect(Object.keys(corpo)).toEqual(['dpsXmlGZipB64']);
    expect(decodificarXml(corpo.dpsXmlGZipB64)).toBe(XML);
  });

  it('corpo de evento usa o campo pedidoRegistroEventoXmlGZipB64', () => {
    const corpo = montarCorpoEvento(XML);
    expect(Object.keys(corpo)).toEqual(['pedidoRegistroEventoXmlGZipB64']);
    expect(decodificarXml(corpo.pedidoRegistroEventoXmlGZipB64)).toBe(XML);
  });
});

describe('validarChaveAcesso', () => {
  it('aceita chave de 50 posicoes alfanumericas maiusculas', () => {
    expect(validarChaveAcesso(CHAVE)).toBe(CHAVE);
  });

  it.each([
    ['49 posicoes', CHAVE.slice(0, 49)],
    ['51 posicoes', CHAVE + '0'],
    ['minusculas', CHAVE.toLowerCase()],
    ['com espaco', CHAVE.slice(0, 49) + ' '],
    ['vazia', ''],
  ])('rejeita chave com %s', (_nome, chave) => {
    expect(() => validarChaveAcesso(chave)).toThrow(ChaveAcessoInvalida);
  });
});

describe('interpretarRespostaEnvio', () => {
  const sucesso = (chave: string) =>
    JSON.stringify({ chaveAcesso: chave, nfseXmlGZipB64: codificarXml(XML) });

  it('201 com chave e XML validos devolve sucesso', () => {
    expect(interpretarRespostaEnvio(201, sucesso(CHAVE))).toEqual({
      tipo: 'sucesso',
      chaveAcesso: CHAVE,
      xml: XML,
    });
  });

  it('chave de tamanho errado no sucesso vira incerto', () => {
    expect(interpretarRespostaEnvio(201, sucesso(CHAVE.slice(0, 49)))).toEqual({
      tipo: 'incerto',
    });
  });

  it('sucesso com corpo que nao e JSON vira incerto', () => {
    expect(interpretarRespostaEnvio(200, 'lixo')).toEqual({ tipo: 'incerto' });
  });

  it('400 com erros legiveis devolve rejeicao com codigo e descricao', () => {
    const corpo = JSON.stringify({
      erros: [
        { codigo: 'E0014', descricao: 'DPS ja existe', extra: 'interno' },
      ],
    });
    const resultado = interpretarRespostaEnvio(400, corpo);
    expect(resultado).toEqual({
      tipo: 'rejeicao',
      motivos: ['E0014 - DPS ja existe'],
    });
    expect(JSON.stringify(resultado)).not.toContain('interno');
  });

  it.each([409, 422])('%i com erros devolve rejeicao', (status) => {
    const corpo = JSON.stringify({ erros: [{ codigo: 'E1', descricao: 'x' }] });
    expect(interpretarRespostaEnvio(status, corpo).tipo).toBe('rejeicao');
  });

  it('400 sem erros legiveis vira incerto', () => {
    expect(interpretarRespostaEnvio(400, 'nada')).toEqual({ tipo: 'incerto' });
  });

  it('5xx vira incerto', () => {
    expect(interpretarRespostaEnvio(503, '')).toEqual({ tipo: 'incerto' });
  });

  it('limita a 20 motivos e a 500 caracteres cada', () => {
    const erros = Array.from({ length: 30 }, (_, i) => ({
      codigo: `E${i}`,
      descricao: 'x'.repeat(1000),
    }));
    const resultado = interpretarRespostaEnvio(400, JSON.stringify({ erros }));
    if (resultado.tipo !== 'rejeicao') throw new Error('esperava rejeicao');
    expect(resultado.motivos).toHaveLength(MAX_MOTIVOS);
    expect(resultado.motivos.every((m) => m.length <= MAX_MOTIVO)).toBe(true);
  });

  it('ignora entradas de erro sem codigo ou descricao textuais', () => {
    const corpo = JSON.stringify({
      erros: [{ codigo: 1 }, { codigo: 'E2', descricao: 'valida' }],
    });
    expect(interpretarRespostaEnvio(400, corpo)).toEqual({
      tipo: 'rejeicao',
      motivos: ['E2 - valida'],
    });
  });
});

describe('interpretarRespostaEvento', () => {
  it('200 com evento legivel devolve aceito com XML', () => {
    const corpo = JSON.stringify({ eventoXmlGZipB64: codificarXml(XML) });
    expect(interpretarRespostaEvento(200, corpo)).toEqual({
      tipo: 'sucesso',
      xml: XML,
    });
  });

  it('400 com erros devolve rejeicao', () => {
    const corpo = JSON.stringify({
      erros: [{ codigo: 'E9', descricao: 'nao' }],
    });
    expect(interpretarRespostaEvento(400, corpo)).toEqual({
      tipo: 'rejeicao',
      motivos: ['E9 - nao'],
    });
  });

  it('200 com XML ilegivel vira incerto', () => {
    const corpo = JSON.stringify({ eventoXmlGZipB64: 'AAAA' });
    expect(interpretarRespostaEvento(200, corpo)).toEqual({ tipo: 'incerto' });
  });

  it('503 vira incerto', () => {
    expect(interpretarRespostaEvento(503, '')).toEqual({ tipo: 'incerto' });
  });
});

describe('leitura de consulta', () => {
  it('lerChaveDps devolve a chave de acesso valida', () => {
    expect(lerChaveDps(JSON.stringify({ chaveAcesso: CHAVE }))).toBe(CHAVE);
  });

  it('lerChaveDps com chave invalida lanca resposta ilegivel', () => {
    expect(() => lerChaveDps(JSON.stringify({ chaveAcesso: 'x' }))).toThrow(
      RespostaIlegivel,
    );
  });

  it('lerXmlNfse devolve o XML decodificado', () => {
    const corpo = JSON.stringify({ nfseXmlGZipB64: codificarXml(XML) });
    expect(lerXmlNfse(corpo)).toBe(XML);
  });

  it('lerXmlNfse com corpo sem campo lanca resposta ilegivel', () => {
    expect(() => lerXmlNfse('{}')).toThrow(RespostaIlegivel);
  });
});

describe('consulta de eventos (campos nao verificados)', () => {
  it('decodifica campos XmlGZipB64 aninhados', () => {
    const corpo = JSON.stringify({
      eventos: [{ eventoXmlGZipB64: codificarXml('<a/>') }],
      outro: { x: [{ dpsXmlGZipB64: codificarXml('<b/>') }] },
    });
    expect(lerXmlsDeEvento(corpo).split('\n')).toEqual(['<a/>', '<b/>']);
  });

  it('sem campo XmlGZipB64 devolve vazio (sem confirmacao)', () => {
    expect(lerXmlsDeEvento('{}')).toBe('');
    expect(lerXmlsDeEvento('{"eventos":[]}')).toBe('');
  });

  it('campo XmlGZipB64 corrompido lanca ilegivel (nunca confirma as cegas)', () => {
    const corpo = JSON.stringify({ eventoXmlGZipB64: 'nao-e-base64!!' });
    expect(() => lerXmlsDeEvento(corpo)).toThrow(RespostaIlegivel);
  });

  it('confirma quando o XML traz a chave e o evento 101101', () => {
    const xmls = `<evento><chNFSe>${CHAVE}</chNFSe><e101101/></evento>`;
    expect(eventoCancelamentoConfirmado(xmls, CHAVE)).toBe(true);
  });

  it('confirma tambem pela descricao de cancelamento', () => {
    const xmls = `<evento><chNFSe>${CHAVE}</chNFSe><xDesc>Cancelamento de NFS-e</xDesc></evento>`;
    expect(eventoCancelamentoConfirmado(xmls, CHAVE)).toBe(true);
  });

  it('sem a chave ou sem marca de cancelamento nao confirma', () => {
    expect(eventoCancelamentoConfirmado('<e101101/>', CHAVE)).toBe(false);
    expect(
      eventoCancelamentoConfirmado(`<chNFSe>${CHAVE}</chNFSe>`, CHAVE),
    ).toBe(false);
    expect(eventoCancelamentoConfirmado('', CHAVE)).toBe(false);
  });

  it('chave de outra nota nao confirma a desta', () => {
    const xmls = '<evento><chNFSe>OUTRA123</chNFSe><e101101/></evento>';
    expect(eventoCancelamentoConfirmado(xmls, CHAVE)).toBe(false);
  });

  it('outro evento da nota com 101101 em campo de dados nao confirma (so o grupo e101101)', () => {
    // e105102 (cancelamento por substituicao) nao e o nosso evento 101101:
    // digito solto de timestamp ou protocolo nao pode virar CANCELADA.
    const xmls =
      `<evento><chNFSe>${CHAVE}</chNFSe><e105102>` +
      `<dhReg>2026-10-11T01:01:01-03:00</dhReg><nProt>101101</nProt>` +
      `</e105102></evento>`;
    expect(eventoCancelamentoConfirmado(xmls, CHAVE)).toBe(false);
  });
});
