import { DpsInvalida, validarDps, type DadosDps } from './dps';
import { dadosDpsMei } from '../../../test/apoio/dados-dps';

function motivosDe(dados: DadosDps): string[] {
  try {
    validarDps(dados);
  } catch (erro) {
    if (erro instanceof DpsInvalida) return erro.motivos;
    throw erro;
  }
  return [];
}

function semCampo(grupo: 'prestador' | 'servico', campo: string): DadosDps {
  const dados = dadosDpsMei();
  delete (dados[grupo] as Record<string, unknown>)[campo];
  return dados;
}

function comCampo(
  grupo: 'prestador' | 'servico' | 'raiz',
  campo: string,
  valor: unknown,
): DadosDps {
  const dados = dadosDpsMei();
  if (grupo === 'raiz') return { ...dados, [campo]: valor };
  return { ...dados, [grupo]: { ...dados[grupo], [campo]: valor } };
}

describe('validarDps', () => {
  it('aceita a DPS minima de MEI', () => {
    expect(motivosDe(dadosDpsMei())).toEqual([]);
  });

  it('aceita descricao com < & aspas (o escape e papel do montador)', () => {
    expect(
      motivosDe(comCampo('servico', 'descricao', 'A < B & "C" \'D\'')),
    ).toEqual([]);
  });

  it('campo obrigatorio ausente cita o nome do campo', () => {
    expect(motivosDe(semCampo('prestador', 'cnpj'))).toEqual([
      'prestador.cnpj: ausente',
    ]);
  });

  it('varios erros juntos aparecem todos', () => {
    const dados = {
      ...dadosDpsMei(),
      prestador: { cnpj: '12', municipio: 4113700, simples: 'MEI' },
      numero: 0,
      ambiente: 'X',
    } as unknown as DadosDps;

    expect(motivosDe(dados)).toEqual([
      'prestador.cnpj: invalido',
      'numero: invalido',
      'ambiente: invalido',
    ]);
  });

  it.each(['0', '0.00', '-1', '1.234', 'abc'])(
    'valor %s e rejeitado',
    (valor) => {
      expect(motivosDe(comCampo('servico', 'valor', valor))).toEqual([
        'servico.valor: invalido',
      ]);
    },
  );

  it.each(['1.5', '1', '1234567.89'])('valor %s e aceito', (valor) => {
    expect(motivosDe(comCampo('servico', 'valor', valor))).toEqual([]);
  });

  it.each([
    ['caractere de controle', 'Taxa \x07 x'],
    ['so espacos', '   '],
    ['mais de 2000 caracteres', 'a'.repeat(2001)],
  ])('descricao com %s e rejeitada', (_nome, descricao) => {
    expect(motivosDe(comCampo('servico', 'descricao', descricao))).toEqual([
      'servico.descricao: invalido',
    ]);
  });

  it.each([
    ['prestador', 'cnpj', 'ABCDEFGHIJKLMN', 'prestador.cnpj: invalido'],
    ['prestador', 'municipio', 123456, 'prestador.municipio: invalido'],
    ['servico', 'codigoNacional', '01010', 'servico.codigoNacional: invalido'],
    ['servico', 'nbs', '12345', 'servico.nbs: invalido'],
    ['raiz', 'competencia', '2026-02-30', 'competencia: invalido'],
    ['raiz', 'emitidaEm', '2026-12-20T10:00:00-03:30', 'emitidaEm: invalido'],
    ['raiz', 'serie', '90000', 'serie: invalido'],
    ['raiz', 'numero', 1000000000000000, 'numero: invalido'],
  ])('%s.%s com formato errado e rejeitado', (grupo, campo, valor, motivo) => {
    expect(motivosDe(comCampo(grupo as 'raiz', campo, valor))).toEqual([
      motivo,
    ]);
  });

  it('serie de 4 digitos e aceita', () => {
    expect(motivosDe(comCampo('raiz', 'serie', '1234'))).toEqual([]);
  });

  it('tomador com documento de 13 digitos e rejeitado', () => {
    const dados: DadosDps = {
      ...dadosDpsMei(),
      tomador: { documento: '1234567890123', nome: 'Tomador' },
    };
    expect(motivosDe(dados)).toEqual(['tomador.documento: invalido']);
  });

  it('endereco do tomador com CEP curto e rejeitado', () => {
    const dados: DadosDps = {
      ...dadosDpsMei(),
      tomador: {
        documento: '22222222000122',
        nome: 'Tomador',
        endereco: {
          municipio: 4113700,
          cep: '8601000',
          logradouro: 'Rua',
          numero: '1',
          bairro: 'Centro',
        },
      },
    };
    expect(motivosDe(dados)).toEqual(['tomador.endereco.cep: invalido']);
  });
});
