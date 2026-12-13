import { randomBytes } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'http';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configurarApp } from '../configurar-app';
import { gerarPfx } from '../../test/apoio/certificado-teste';
import {
  criarEscritorioComCliente,
  desconectarEmissaoDeTeste,
  limparEmissaoDeTeste,
} from '../../test/apoio/emissao-apoio';
import { entrar, ORIGEM } from '../../test/apoio/escritorio';
import { LeitorPfx } from './infra/certificados/leitor-pfx';

jest.setTimeout(60000);

// Vazamento: senha, PFX (inteiro ou base64) e texto do certificado nunca aparecem em log, resposta ou erro.
const SENHA = 'senha-vazamento-SECRETA-7';
const TITULAR = 'TITULAR-SIGILOSO-LTDA';
const CNPJ = '12345678000195';

const CASOS = [
  [
    'senha errada',
    () => gerarPfx({ senha: 'outra', titular: TITULAR, cnpj: CNPJ }),
  ],
  [
    'vencido',
    () =>
      gerarPfx({
        senha: SENHA,
        titular: TITULAR,
        cnpj: CNPJ,
        validoAte: new Date('2020-01-01'),
      }),
  ],
  [
    'CNPJ diferente',
    () => gerarPfx({ senha: SENHA, titular: TITULAR, cnpj: '99999999000191' }),
  ],
  ['corrompido', () => Buffer.from(`lixo ${SENHA} ${TITULAR}`)],
] as const;

describe('vazamento do certificado', () => {
  let app: INestApplication;
  let http: Server;
  let chaveAnterior: string | undefined;
  let saida: string[];

  beforeAll(async () => {
    chaveAnterior = process.env.EMISSAO_CHAVE_MESTRA;
    process.env.EMISSAO_CHAVE_MESTRA = randomBytes(32).toString('base64');
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = modulo.createNestApplication();
    configurarApp(app);
    await app.init();
    http = app.getHttpServer() as Server;
  });

  beforeEach(() => {
    saida = [];
    const gravar = (pedaco: unknown) => {
      saida.push(String(pedaco));
      return true;
    };
    jest.spyOn(process.stdout, 'write').mockImplementation(gravar);
    jest.spyOn(process.stderr, 'write').mockImplementation(gravar);
    for (const metodo of ['log', 'error', 'warn', 'info', 'debug'] as const) {
      jest.spyOn(console, metodo).mockImplementation((...args: unknown[]) => {
        saida.push(args.map(String).join(' '));
      });
    }
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await limparEmissaoDeTeste();
    await desconectarEmissaoDeTeste();
    await app.close();
    if (chaveAnterior === undefined) delete process.env.EMISSAO_CHAVE_MESTRA;
    else process.env.EMISSAO_CHAVE_MESTRA = chaveAnterior;
  });

  function segredosDe(pfx: Buffer): string[] {
    return [
      SENHA,
      TITULAR,
      pfx.toString('base64'),
      pfx.toString('base64').slice(0, 60),
      '-----BEGIN',
    ];
  }

  function nenhumSegredo(
    texto: string,
    segredos: string[],
    onde: string,
  ): void {
    for (const segredo of segredos) {
      if (texto.includes(segredo)) throw new Error(`segredo vazou em ${onde}`);
    }
  }

  it.each(CASOS)(
    '%s: nada de senha, PFX ou titular em log, resposta ou erro',
    async (_nome, gerar) => {
      const e = await criarEscritorioComCliente(CNPJ);
      const sessao = await entrar(http, e);
      const pfx = gerar();

      const resposta = await request(http)
        .post(`/clientes/${e.clienteId}/certificado`)
        .set('Origin', ORIGEM)
        .set('Cookie', sessao.cookie)
        .set('X-CSRF-Token', sessao.csrf)
        .field('senha', SENHA)
        .attach('arquivo', pfx, 'a1.pfx');

      expect(resposta.status).toBeGreaterThanOrEqual(400);
      const segredos = segredosDe(pfx);
      nenhumSegredo(JSON.stringify(resposta.body), segredos, 'resposta');
      nenhumSegredo(saida.join('\n'), segredos, 'log');
    },
  );

  it.each(CASOS)(
    '%s: a excecao do leitor nao carrega segredo (mensagem, stack, nome)',
    async (_nome, gerar) => {
      const pfx = gerar();
      let erro: unknown;
      try {
        await new LeitorPfx().ler(pfx, 'senha-errada-de-proposito');
      } catch (e) {
        erro = e;
      }

      expect(erro).toBeInstanceOf(Error);
      const texto = [
        String(erro),
        (erro as Error).stack ?? '',
        JSON.stringify(erro),
      ].join('\n');
      nenhumSegredo(texto, segredosDe(pfx), 'excecao');
    },
  );

  it('cadastro valido tambem nao escreve segredo em log e a resposta nao traz chave privada', async () => {
    const e = await criarEscritorioComCliente(CNPJ);
    const sessao = await entrar(http, e);
    const pfx = gerarPfx({ senha: SENHA, titular: TITULAR, cnpj: CNPJ });

    const resposta = await request(http)
      .post(`/clientes/${e.clienteId}/certificado`)
      .set('Origin', ORIGEM)
      .set('Cookie', sessao.cookie)
      .set('X-CSRF-Token', sessao.csrf)
      .field('senha', SENHA)
      .attach('arquivo', pfx, 'a1.pfx')
      .expect(201);

    nenhumSegredo(
      JSON.stringify(resposta.body),
      ['PRIVATE KEY', SENHA],
      'resposta',
    );
    nenhumSegredo(saida.join('\n'), segredosDe(pfx), 'log');
  });
});
