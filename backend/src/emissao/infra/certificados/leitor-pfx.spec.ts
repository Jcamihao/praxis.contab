import { gerarPfx } from '../../../../test/apoio/certificado-teste';
import { CertificadoInvalido } from '../../dominio/erros';
import { LeitorPfx } from './leitor-pfx';

jest.setTimeout(30000);

const CNPJ = '12345678000195';
const SENHA = 'senha-de-teste-123';

describe('LeitorPfx', () => {
  const leitor = new LeitorPfx();

  it('le titular, CNPJ (otherName ICP-Brasil) e validade do PFX com senha certa', async () => {
    const validoAte = new Date('2030-03-04T05:06:07Z');
    const pfx = gerarPfx({
      senha: SENHA,
      titular: 'Empresa de Teste LTDA',
      cnpj: CNPJ,
      validoAte,
    });

    const dados = await leitor.ler(pfx, SENHA);

    expect(dados.cnpjTitular).toBe(CNPJ);
    expect(dados.titular).toBe('Empresa de Teste LTDA');
    expect(dados.validoAte.getTime()).toBe(validoAte.getTime());
    expect(dados.validoDe.getTime()).toBeLessThan(Date.now());
  });

  it('usa o CN "NOME:CNPJ" quando nao ha otherName', async () => {
    const pfx = gerarPfx({
      senha: SENHA,
      titular: 'Outra LTDA',
      cnpj: CNPJ,
      cnpjNoCn: true,
    });

    const dados = await leitor.ler(pfx, SENHA);

    expect(dados.cnpjTitular).toBe(CNPJ);
    expect(dados.titular).toBe('Outra LTDA');
  });

  it('impressao digital e SHA-256 hex do certificado (64 caracteres, estavel entre leituras)', async () => {
    const pfx = gerarPfx({ senha: SENHA, cnpj: CNPJ });

    const a = await leitor.ler(pfx, SENHA);
    const b = await leitor.ler(pfx, SENHA);

    expect(a.impressaoDigital).toMatch(/^[0-9a-f]{64}$/);
    expect(a.impressaoDigital).toBe(b.impressaoDigital);
  });

  it('senha errada lanca CertificadoInvalido', async () => {
    const pfx = gerarPfx({ senha: SENHA, cnpj: CNPJ });

    await expect(leitor.ler(pfx, 'outra-senha')).rejects.toBeInstanceOf(
      CertificadoInvalido,
    );
  });

  it('arquivo corrompido lanca CertificadoInvalido', async () => {
    const lixo = Buffer.from('isto nao e um PFX de jeito nenhum');

    await expect(leitor.ler(lixo, SENHA)).rejects.toBeInstanceOf(
      CertificadoInvalido,
    );
  });

  it('sem CNPJ em lugar nenhum lanca CertificadoInvalido', async () => {
    const pfx = gerarPfx({ senha: SENHA, titular: 'Sem CNPJ' });

    await expect(leitor.ler(pfx, SENHA)).rejects.toBeInstanceOf(
      CertificadoInvalido,
    );
  });

  it('escolhe o certificado do titular mesmo com certificado de AC antes na lista', async () => {
    const pfx = gerarPfx({ senha: SENHA, cnpj: CNPJ, cadeiaAntes: true });

    const dados = await leitor.ler(pfx, SENHA);

    expect(dados.cnpjTitular).toBe(CNPJ);
  });

  it('PFX sem chave privada vira CertificadoInvalido', async () => {
    const pfx = gerarPfx({ senha: SENHA, cnpj: CNPJ, semChave: true });

    await expect(leitor.ler(pfx, SENHA)).rejects.toBeInstanceOf(
      CertificadoInvalido,
    );
  });
});
