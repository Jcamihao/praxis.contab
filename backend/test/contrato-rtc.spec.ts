// @contrato: roda contra as calculadoras reais (containers em app/infra), não entra no `npm test`.
// Rodar com `npm run test:contrato` (subir antes: `docker compose -f infra/docker-compose.calc.yml up -d --no-build` em app/).
// Sem os containers no ar, falha (nada de skip). URLs: RTC_REGIME_REGULAR_URL e RTC_SIMPLES_NACIONAL_URL, com padrão local.
// Vigência: o banco gerado só tem alíquotas de 2026 e tpDoc do Simples só a partir de 2027. Por isso
// o golden do regime é de 2026 (sem aliquotasNominais) e o do Simples é de 2027. O caminho de 2027 com
// alíquotas fica coberto só pelo servidor falso de rtc.facade.spec.ts.
import {
  RtcContratoError,
  RtcFacade,
  type OperacaoRtc,
  type ResultadoRtc,
} from '../src/integracao-rtc';

const REGIME_URL =
  process.env.RTC_REGIME_REGULAR_URL ?? 'http://127.0.0.1:8080/api';
const SIMPLES_URL =
  process.env.RTC_SIMPLES_NACIONAL_URL ?? 'http://127.0.0.1:8082/api';
const DECIMAL = /^\d+\.\d{2}$/;

describe('@contrato calculadoras RTC reais', () => {
  const facade = new RtcFacade({
    regimeRegularUrl: REGIME_URL,
    simplesNacionalUrl: SIMPLES_URL,
  });

  // Operação de repos/calculadora-rtc-regime-regular/docs/exemplos.md, adaptada a 2026 (sem aliquotasNominais).
  // O item 2 perde o impostoSeletivo (o núcleo ainda não o envia) e ganha baseCalculo '150.00' (a base do exemplo).
  const operacaoRegime: OperacaoRtc = {
    id: '6194602ea71cbf9431c236de4409d920',
    dhFatoGerador: '2026-06-01T10:00:00-03:00',
    uf: 'RS',
    codigoUf: 43,
    municipio: 4314902,
    crt: 3,
    itens: [
      {
        numero: 1,
        ncm: '10063021',
        cst: '200',
        cClassTrib: '200003',
        baseCalculo: '100.00',
        quantidade: '20',
        unidade: 'KG',
      },
      {
        numero: 2,
        ncm: '22030000',
        cst: '000',
        cClassTrib: '000001',
        baseCalculo: '150.00',
        quantidade: '12',
        unidade: 'LT',
      },
      {
        numero: 3,
        nbs: '122011200',
        cst: '200',
        cClassTrib: '200028',
        baseCalculo: '1200.00',
      },
      {
        numero: 4,
        ncm: '02013000',
        cst: '200',
        cClassTrib: '200035',
        baseCalculo: '80.00',
      },
    ],
  };

  it('regime regular 2026: itens 1 a 3 SIMULADO com valores decimais; item 4 ERRO REG-011', async () => {
    const res: ResultadoRtc = await facade.calcular(operacaoRegime);
    expect(res.calculadora).toBe('REGIME_REGULAR');
    expect(res.versao).toMatch(/^\d+\.\d+\.\d+$/);
    expect(res.itens.map((i) => i.estado)).toEqual([
      'SIMULADO',
      'SIMULADO',
      'SIMULADO',
      'ERRO',
    ]);
    for (const item of res.itens.slice(0, 3)) {
      expect(item.vCbs).toMatch(DECIMAL);
      expect(item.vIbs).toMatch(DECIMAL);
    }
    expect(res.itens[3].erro?.codigo).toBe('REG-011');
    expect(res.itens[3].erro?.descricao).toEqual(expect.any(String));
  });

  it('regime regular 2026: item 1 (alíquota zero, CST 200 / 200003) sai com CBS 0.00', async () => {
    const res = await facade.calcular(operacaoRegime);
    expect(res.itens[0]).toMatchObject({
      numero: 1,
      estado: 'SIMULADO',
      vCbs: '0.00',
      vIbs: '0.00',
    });
  });

  it('regime regular 2026 com tpDoc 55 (NF-e) e sem alíquotas: a calculadora aceita o tpDoc como string', async () => {
    const res = await facade.calcular({
      ...operacaoRegime,
      tpDoc: '55',
      itens: [operacaoRegime.itens[0]],
    });
    expect(res.itens[0].estado).toBe('SIMULADO');
  });

  it('Simples 2027: CRT 1 com cAtivSN 01 calcula CBS 26.12 e IBS 11.88 (caso dourado da calculadora)', async () => {
    const res = await facade.calcular({
      id: '507f1f77bcf86cd799439011',
      dhFatoGerador: '2027-03-15T10:00:00-03:00',
      uf: 'SP',
      codigoUf: 35,
      municipio: 3550308,
      crt: 1,
      tpDoc: '55',
      itens: [
        {
          numero: 1,
          cAtivSN: '01',
          cst: '000',
          cClassTrib: '000001',
          baseCalculo: '950.00',
          pIBSSN: '1.25',
          pCBSSN: '2.75',
        },
      ],
    });
    expect(res.calculadora).toBe('SIMPLES_NACIONAL');
    expect(res.itens).toEqual([
      {
        numero: 1,
        estado: 'SIMULADO',
        vCbs: '26.12',
        vIbs: '11.88',
        vIs: '0.00',
      },
    ]);
  });

  it('Simples 2027: item com cAtivSN desconhecido vira ERRO NAO_CALCULADO, o outro segue SIMULADO', async () => {
    const res = await facade.calcular({
      id: 'simples-2-itens',
      dhFatoGerador: '2027-03-15T10:00:00-03:00',
      uf: 'SP',
      codigoUf: 35,
      municipio: 3550308,
      crt: 1,
      tpDoc: '55',
      itens: [
        {
          numero: 1,
          cAtivSN: '01',
          cst: '000',
          cClassTrib: '000001',
          baseCalculo: '950.00',
          pIBSSN: '1.25',
          pCBSSN: '2.75',
        },
        {
          numero: 2,
          cAtivSN: '99',
          cst: '000',
          cClassTrib: '000001',
          baseCalculo: '10.00',
          pIBSSN: '1.25',
          pCBSSN: '2.75',
        },
      ],
    });
    expect(res.itens.map((i) => i.estado)).toEqual(['SIMULADO', 'ERRO']);
    expect(res.itens[1].erro?.codigo).toBe('NAO_CALCULADO');
  });

  it('Simples 2026: tpDoc 55 nao tem vigencia no banco gerado e vira RtcContratoError (VSN-015)', async () => {
    const erro = await facade
      .calcular({
        id: 'simples-2026',
        dhFatoGerador: '2026-06-01T10:00:00-03:00',
        uf: 'SP',
        codigoUf: 35,
        municipio: 3550308,
        crt: 1,
        tpDoc: '55',
        itens: [
          {
            numero: 1,
            cAtivSN: '01',
            cst: '000',
            cClassTrib: '000001',
            baseCalculo: '950.00',
            pIBSSN: '1.25',
            pCBSSN: '2.75',
          },
        ],
      })
      .catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(RtcContratoError);
    expect((erro as RtcContratoError).codigos).toEqual(['VSN-015']);
  });
});
