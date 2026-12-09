// Executar com Node 22.19+ e OPEN_NFSE_DIST apontando para dist/index.js.
// Este ensaio não usa certificados, banco ou rede.
require('reflect-metadata');
const { Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');

if (!process.env.OPEN_NFSE_DIST) {
  throw new Error('Informe o caminho do arquivo em OPEN_NFSE_DIST.');
}
class PrototipoModulo {}
Module({
  providers: [{
    provide: 'OPEN_NFSE',
    useFactory: () => import(pathToFileURL(resolve(process.env.OPEN_NFSE_DIST)).href),
  }],
  exports: ['OPEN_NFSE'],
})(PrototipoModulo);

(async () => {
  const app = await NestFactory.createApplicationContext(PrototipoModulo, { logger: false });
  try {
    if (typeof app.get('OPEN_NFSE').NfseClient !== 'function') {
      throw new Error('NfseClient indisponível.');
    }
    console.log('NestJS carregou NfseClient.');
  } finally {
    await app.close();
  }
})().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
