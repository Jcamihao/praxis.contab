import type { DadosDps } from '../../src/emissao/dominio/dps';

export function dadosDpsMei(): DadosDps {
  return {
    prestador: { cnpj: '11111111000111', municipio: 4113700, simples: 'MEI' },
    servico: {
      codigoNacional: '010101',
      descricao: 'Servico de teste',
      valor: '100.00',
    },
    competencia: '2026-12-20',
    emitidaEm: '2026-12-20T10:00:00-03:00',
    serie: '1',
    numero: 1,
    ambiente: 'PRODUCAO_RESTRITA',
  };
}

export function dadosDpsSimplesComTomadorCnpj(): DadosDps {
  return {
    ...dadosDpsMei(),
    prestador: { cnpj: '11111111000111', municipio: 4113700, simples: 'SN' },
    tomador: {
      documento: '22222222000122',
      nome: 'Tomador Exemplo LTDA',
      endereco: {
        municipio: 4113700,
        cep: '86010000',
        logradouro: 'Rua Exemplo',
        numero: '200',
        bairro: 'Centro',
      },
    },
  };
}

export function dadosDpsComTomadorCpf(): DadosDps {
  return {
    ...dadosDpsMei(),
    tomador: { documento: '12345678909', nome: 'Maria Exemplo' },
  };
}

export function dadosDpsComDescricaoEspecial(): DadosDps {
  return {
    ...dadosDpsMei(),
    servico: {
      ...dadosDpsMei().servico,
      descricao: 'Taxa <A> & "B" \'C\'',
    },
  };
}
