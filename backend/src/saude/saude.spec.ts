import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { Server } from 'http';
import { SaudeController } from './saude.controller';

describe('GET /saude', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      controllers: [SaudeController],
    }).compile();
    app = modulo.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('responde 200 com status ok', async () => {
    const resposta = await request(app.getHttpServer() as Server)
      .get('/saude')
      .expect(200);
    expect(resposta.body).toEqual({ status: 'ok' });
  });
});
