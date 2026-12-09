import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'fs';
import { createConnection } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../app.module';
import { TenantPrismaService } from '../prisma';
import { configurarApp } from '../configurar-app';
import {
  apagarEscritorios,
  criarEscritorio,
  desconectarOwner,
  entrar,
  ORIGEM,
} from '../../test/apoio/escritorio';

jest.mock('os', () => ({
  ...jest.requireActual<typeof import('os')>('os'),
  tmpdir: jest.fn(),
}));

jest.setTimeout(30000);
// Diretório temporário próprio: outras suítes em paralelo também gravam em /tmp.
const tmpPrivado = mkdtempSync(
  join(
    jest.requireActual<typeof import('os')>('os').tmpdir(),
    'praxis-contab-teste-',
  ),
);

const temporarios = () =>
  readdirSync(tmpdir()).filter((n) => /^praxis-contab-[0-9a-f-]{36}$/.test(n));
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('limpeza dos arquivos temporários do upload', () => {
  let app: INestApplication;
  let http: Server;
  const owner = new PrismaClient({
    datasourceUrl: process.env.DATABASE_URL_OWNER,
  });
  const ids: string[] = [];
  beforeAll(async () => {
    jest.mocked(tmpdir).mockReturnValue(tmpPrivado);
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = modulo.createNestApplication();
    configurarApp(app);
    await app.init();
    await app.listen(0, '127.0.0.1');
    http = app.getHttpServer() as Server;
  });
  afterAll(async () => {
    const tenantOwner = new TenantPrismaService(owner);
    for (const escritorioId of ids) {
      await tenantOwner.comEscritorio(escritorioId, async (tx) => {
        await tx.conferenciaItem.deleteMany({ where: { escritorioId } });
        await tx.documento.deleteMany({ where: { escritorioId } });
        await tx.conferencia.deleteMany({ where: { escritorioId } });
      });
    }
    await owner.$disconnect();
    await apagarEscritorios();
    await desconectarOwner();
    await app.close();
    rmSync(tmpPrivado, { recursive: true, force: true });
  });

  it('remove os temporários no sucesso (nome malicioso não vira caminho)', async () => {
    const a = await criarEscritorio([{ modulo: 'conferencia', ativo: true }]);
    ids.push(a.id);
    const s = await entrar(http, a);
    const antes = temporarios().length;
    await request(http)
      .post('/conferencias')
      .set('Cookie', s.cookie)
      .set('Origin', ORIGEM)
      .set('X-CSRF-Token', s.csrf)
      .attach('arquivos[]', Buffer.from('não é xml'), '../../etc/passwd.xml')
      .attach('arquivos[]', Buffer.from('outro'), 'b.xml')
      .expect(201);
    await espera(200);
    expect(temporarios().length).toBe(antes);
  });

  it('remove os temporários e cria com permissão 0600 quando o cliente derruba a conexão no meio do envio', async () => {
    const a = await criarEscritorio([{ modulo: 'conferencia', ativo: true }]);
    ids.push(a.id);
    const s = await entrar(http, a);
    const antes = new Set(temporarios());
    const porta = (http.address() as AddressInfo).port;
    const limite = '----limite';
    const parte = (nome: string, corpo: string) =>
      `--${limite}\r\nContent-Disposition: form-data; name="arquivos[]"; filename="${nome}"\r\nContent-Type: text/xml\r\n\r\n${corpo}\r\n`;
    const corpoParcial =
      parte('a.xml', 'um') +
      parte('b.xml', 'dois') +
      parte('c.xml', 'x'.repeat(100));
    const cabecalho =
      `POST /conferencias HTTP/1.1\r\nHost: 127.0.0.1\r\nCookie: ${s.cookie}\r\n` +
      `Origin: ${ORIGEM}\r\nX-CSRF-Token: ${s.csrf}\r\n` +
      `Content-Type: multipart/form-data; boundary=${limite}\r\nContent-Length: 100000\r\n\r\n`;
    const socket = createConnection(porta, '127.0.0.1');
    await new Promise<void>((ok) => socket.once('connect', ok));
    socket.write(cabecalho + corpoParcial);
    await espera(500);
    const durante = temporarios().filter((n) => !antes.has(n));
    expect(durante.length).toBeGreaterThan(0);
    for (const n of durante)
      expect(statSync(join(tmpdir(), n)).mode & 0o777).toBe(0o600);
    socket.destroy();
    await espera(1000);
    expect(temporarios().filter((n) => !antes.has(n))).toEqual([]);
  });
});
