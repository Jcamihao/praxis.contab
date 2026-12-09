import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import type { Server } from 'http';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configurarApp } from '../configurar-app';
import { TenantPrismaService } from '../prisma';
import {
  apagarEscritorios,
  criarEscritorio,
  desconectarOwner,
  entrar,
  ORIGEM,
} from '../../test/apoio/escritorio';

jest.setTimeout(30000);
describe('API da conferência', () => {
  let app: INestApplication;
  let http: Server;
  const owner = new PrismaClient({
    datasourceUrl: process.env.DATABASE_URL_OWNER,
  });
  const ids: string[] = [];
  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = modulo.createNestApplication();
    configurarApp(app);
    await app.init();
    http = app.getHttpServer() as Server;
  });
  afterAll(async () => {
    const tenantOwner = new TenantPrismaService(owner);
    for (const escritorioId of ids) {
      await tenantOwner.comEscritorio(escritorioId, async (tx) => {
        await tx.conferenciaItem.deleteMany({ where: { escritorioId } });
        await tx.documento.deleteMany({ where: { escritorioId } });
        await tx.conferencia.deleteMany({ where: { escritorioId } });
        await tx.cliente.deleteMany({ where: { escritorioId } });
      });
    }
    await owner.$disconnect();
    await apagarEscritorios();
    await desconectarOwner();
    await app.close();
  });
  it('exige autenticação e módulo e isola os escritórios', async () => {
    const a = await criarEscritorio([{ modulo: 'conferencia', ativo: true }]);
    const b = await criarEscritorio([{ modulo: 'conferencia', ativo: true }]);
    const sem = await criarEscritorio();
    ids.push(a.id, b.id, sem.id);
    const sa = await entrar(http, a),
      sb = await entrar(http, b),
      ss = await entrar(http, sem);
    await request(http).get('/conferencias').expect(401);
    await request(http)
      .get('/conferencias')
      .set('Cookie', ss.cookie)
      .expect(403);
    const criado = await request(http)
      .post('/conferencias')
      .set('Cookie', sa.cookie)
      .set('Origin', ORIGEM)
      .set('X-CSRF-Token', sa.csrf)
      .attach('arquivos[]', Buffer.from('não é xml'), 'teste.xml')
      .expect(201);
    const id = (criado.body as { id: string }).id;
    expect(id).toBeTruthy();
    let excesso = request(http)
      .post('/conferencias')
      .set('Cookie', sa.cookie)
      .set('Origin', ORIGEM)
      .set('X-CSRF-Token', sa.csrf);
    for (let n = 0; n < 201; n++)
      excesso = excesso.attach('arquivos[]', Buffer.from('x'), `${n}.xml`);
    await excesso.expect(413).expect(({ body }) => {
      expect((body as { codigo: string }).codigo).toBe('LIMITE_ARQUIVOS');
    });
    const detalhe = await request(http)
      .get(`/conferencias/${id}`)
      .set('Cookie', sa.cookie)
      .expect(200);
    expect(detalhe.body).toMatchObject({
      aviso: 'cálculo simulado, apoio ao contador',
      documentos: [{ estado: 'rejeitado', motivo: 'XML_INVALIDO' }],
    });
    await request(http)
      .get(`/conferencias/${id}`)
      .set('Cookie', sb.cookie)
      .expect(404);
    await request(http)
      .get(`/conferencias/${id}/export.csv`)
      .set('Cookie', sb.cookie)
      .expect(404);
    await request(http)
      .get(`/conferencias/${id}/export.csv`)
      .set('Cookie', sa.cookie)
      .expect('Content-Type', /text\/csv/)
      .expect(200);
    await request(http)
      .post('/clientes')
      .set('Cookie', sa.cookie)
      .set('Origin', ORIGEM)
      .set('X-CSRF-Token', sa.csrf)
      .send({
        cnpj: '11222333000181',
        nome: 'Empresa',
        crt: 3,
        uf: 'SP',
        codigoUf: 35,
        municipio: 3550308,
      })
      .expect(201);
    await request(http)
      .post('/clientes')
      .set('Cookie', sa.cookie)
      .set('Origin', ORIGEM)
      .set('X-CSRF-Token', sa.csrf)
      .send({
        cnpj: '11222333000180',
        nome: 'Empresa',
        crt: 3,
        uf: 'SP',
        codigoUf: 35,
        municipio: 3550308,
      })
      .expect(400);
    const lista = await request(http)
      .get('/clientes')
      .set('Cookie', sb.cookie)
      .expect(200);
    expect(lista.body).toEqual([]);
  });

  it('exige CSRF nas rotas que mudam estado e esconde recurso de outro escritório', async () => {
    const a = await criarEscritorio([{ modulo: 'conferencia', ativo: true }]);
    const b = await criarEscritorio([{ modulo: 'conferencia', ativo: true }]);
    ids.push(a.id, b.id);
    const sa = await entrar(http, a),
      sb = await entrar(http, b);
    for (const rota of [
      '/clientes',
      '/conferencias',
      '/conferencias/x/documentos/y/reprocessar',
    ]) {
      await request(http)
        .post(rota)
        .set('Cookie', sa.cookie)
        .set('Origin', ORIGEM)
        .expect(403);
      await request(http)
        .post(rota)
        .set('Cookie', sa.cookie)
        .set('X-CSRF-Token', sa.csrf)
        .expect(403);
    }
    const criado = await request(http)
      .post('/conferencias')
      .set('Cookie', sa.cookie)
      .set('Origin', ORIGEM)
      .set('X-CSRF-Token', sa.csrf)
      .attach('arquivos[]', Buffer.from('não é xml'), 'teste.xml')
      .expect(201);
    const id = (criado.body as { id: string }).id;
    const docId = (
      (await request(http).get(`/conferencias/${id}`).set('Cookie', sa.cookie))
        .body as { documentos: { id: string }[] }
    ).documentos[0].id;
    await request(http)
      .post(`/conferencias/${id}/documentos/${docId}/reprocessar`)
      .set('Cookie', sb.cookie)
      .set('Origin', ORIGEM)
      .set('X-CSRF-Token', sb.csrf)
      .expect(404);
    await request(http)
      .get('/conferencias/nao-existe')
      .set('Cookie', sa.cookie)
      .expect(404);
  });
});
