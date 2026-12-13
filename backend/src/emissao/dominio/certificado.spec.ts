import {
  CertificadoInvalido,
  CertificadoVencido,
  CnpjDoCertificadoDiferente,
} from './erros';
import {
  aadCertificado,
  desempacotarSegredo,
  empacotarSegredo,
  validarCertificado,
} from './certificado';

const agora = new Date('2026-12-13T12:00:00Z');
const dados = {
  cnpjTitular: '12345678000195',
  titular: 'Empresa LTDA',
  validoDe: new Date('2026-01-01T00:00:00Z'),
  validoAte: new Date('2027-01-01T00:00:00Z'),
  impressaoDigital: 'ab',
};

describe('validarCertificado', () => {
  it('aceita certificado vigente com o CNPJ do cliente', () => {
    expect(() =>
      validarCertificado(dados, '12345678000195', agora),
    ).not.toThrow();
  });

  it('rejeita certificado vencido (validoAte no passado)', () => {
    const vencido = { ...dados, validoAte: new Date('2026-06-01T00:00:00Z') };
    expect(() => validarCertificado(vencido, '12345678000195', agora)).toThrow(
      CertificadoVencido,
    );
  });

  it('rejeita certificado cujo validoAte e exatamente agora', () => {
    const limite = { ...dados, validoAte: agora };
    expect(() => validarCertificado(limite, '12345678000195', agora)).toThrow(
      CertificadoVencido,
    );
  });

  it('rejeita CNPJ do titular diferente do cliente', () => {
    expect(() => validarCertificado(dados, '99999999000191', agora)).toThrow(
      CnpjDoCertificadoDiferente,
    );
  });
});

describe('aadCertificado', () => {
  it('amarra o envelope ao escritorio e ao cliente', () => {
    expect(aadCertificado('esc-1', 'cli-1')).toBe('esc-1:cli-1');
    expect(aadCertificado('esc-1', 'cli-2')).not.toBe(
      aadCertificado('esc-2', 'cli-1'),
    );
  });
});

describe('empacotarSegredo / desempacotarSegredo', () => {
  it('ida e volta devolve PFX e senha', () => {
    const pfx = Buffer.from([0x30, 0x82, 0x01, 0x02]);
    const volta = desempacotarSegredo(empacotarSegredo(pfx, 'senha-x'));
    expect(volta.pfx.equals(pfx)).toBe(true);
    expect(volta.senha).toBe('senha-x');
  });

  it('conteudo invalido lanca CertificadoInvalido sem ecoar o conteudo', () => {
    const lixo = Buffer.from('nao-e-json-{segredo');
    let erro: unknown;
    try {
      desempacotarSegredo(lixo);
    } catch (e) {
      erro = e;
    }
    expect(erro).toBeInstanceOf(CertificadoInvalido);
    expect(String(erro)).not.toContain('segredo');
  });
});
