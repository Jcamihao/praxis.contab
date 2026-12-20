/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment */
// fast-xml-parser devolve any: as checagens abaixo conferem a forma do XML gerado.
import { readFileSync } from 'fs';
import { join } from 'path';
import { XMLParser } from 'fast-xml-parser';
import { DpsInvalida } from '../../dominio/dps';
import {
  dadosDpsComDescricaoEspecial,
  dadosDpsComTomadorCpf,
  dadosDpsMei,
  dadosDpsSimplesComTomadorCnpj,
} from '../../../../test/apoio/dados-dps';
import { MontadorDpsNacional } from './montador-dps-nacional';

// Fixture derivada do bloco DPS do exemplo oficial da Receita (backend/test/fixtures/xml/nfse-oficial-receita.xml),
// ajustada ao leiaute 1.02 do XSD: ordem dos elementos, versao, MEI (opSimpNac 2) e sem tomador.
const FIXTURE_MEI = join(
  __dirname,
  '../../../../test/fixtures/emissao/dps-mei-minima.xml',
);

const montador = new MontadorDpsNacional();

function analisar(xml: string): any {
  return new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    parseTagValue: false,
  }).parse(xml);
}

function infDps(xml: string): any {
  return analisar(xml).DPS.infDPS;
}

describe('MontadorDpsNacional', () => {
  it('DPS minima de MEI bate estruturalmente com a fixture', () => {
    const xml = montador.montar(dadosDpsMei());

    expect(analisar(xml)).toEqual(analisar(readFileSync(FIXTURE_MEI, 'utf8')));
  });

  it('Simples Nacional com tomador CNPJ e endereco', () => {
    const dps = infDps(montador.montar(dadosDpsSimplesComTomadorCnpj()));

    expect(dps.prest.regTrib.opSimpNac).toBe('3');
    expect(dps.toma.CNPJ).toBe('22222222000122');
    expect(dps.toma.xNome).toBe('Tomador Exemplo LTDA');
    expect(dps.toma.end.endNac).toEqual({ cMun: '4113700', CEP: '86010000' });
    expect(dps.toma.end.xLgr).toBe('Rua Exemplo');
  });

  it('tomador CPF sem endereco', () => {
    const dps = infDps(montador.montar(dadosDpsComTomadorCpf()));

    expect(dps.toma.CPF).toBe('12345678909');
    expect(dps.toma.CNPJ).toBeUndefined();
    expect(dps.toma.end).toBeUndefined();
  });

  it('sem tomador, o grupo toma nao aparece', () => {
    expect(infDps(montador.montar(dadosDpsMei())).toma).toBeUndefined();
  });

  it('descricao com < & aspas sai escapada e volta igual ao ler', () => {
    const dados = dadosDpsComDescricaoEspecial();
    const xml = montador.montar(dados);

    expect(xml).not.toContain('<A>');
    expect(xml).toContain('&lt;A&gt;');
    expect(xml).toContain('&amp;');
    expect(infDps(xml).serv.cServ.xDescServ).toBe(dados.servico.descricao);
  });

  it('valor com uma casa decimal sai com duas casas', () => {
    const dados = dadosDpsMei();
    dados.servico.valor = '1.5';

    expect(infDps(montador.montar(dados)).valores.vServPrest.vServ).toBe(
      '1.50',
    );
  });

  it('Id da infDPS tem 45 caracteres com serie e numero preenchidos a esquerda', () => {
    const dados = { ...dadosDpsMei(), serie: '7', numero: 15 };
    const id = infDps(montador.montar(dados))['@_Id'];

    expect(id).toBe('DPS411370021111111100011100007000000000000015');
    expect(id).toHaveLength(45);
  });

  it('nao emite Signature', () => {
    expect(montador.montar(dadosDpsMei())).not.toContain('Signature');
  });

  it('dados invalidos nao geram XML', () => {
    const dados = dadosDpsMei();
    dados.servico.valor = '0';

    expect(() => montador.montar(dados)).toThrow(DpsInvalida);
  });
});
