import { readFileSync } from 'fs';
import { join } from 'path';
import { Logger } from '@nestjs/common';
import { EntregaConferenciaAdaptador } from './entrega-conferencia-adaptador';

// A fixture e um NFS-e nacional valido (fixture ficticia do modulo conferencia).
const FIXTURES = join(
  __dirname,
  '..',
  '..',
  '..',
  '..',
  'test',
  'fixtures',
  'xml',
);
const XML = readFileSync(join(FIXTURES, 'nfse-nacional.xml'), 'utf8');
const CHAVE = 'NFS43051082112345678000195000000000000126110000000011';
const NOTA = { escritorioId: 'esc-1', clienteId: 'cli-1', xmlAutorizado: XML };

class ConferenciaFalsa {
  readonly criados: { escritorioId: string; nome: string; xml: string }[] = [];
  jaRecebida = false;
  falharCriar = 0;
  erroForcado: Error | undefined;

  chaveJaRecebida(): Promise<boolean> {
    return Promise.resolve(this.jaRecebida);
  }

  criar(
    escritorioId: string,
    arquivos: { nome: string; conteudo?: Buffer }[],
  ): Promise<{ id: string }> {
    if (this.erroForcado) return Promise.reject(this.erroForcado);
    if (this.falharCriar > 0) {
      this.falharCriar--;
      return Promise.reject(new Error('banco indisponivel'));
    }
    const arquivo = arquivos[0];
    this.criados.push({
      escritorioId,
      nome: arquivo.nome,
      xml: arquivo.conteudo?.toString('utf8') ?? '',
    });
    return Promise.resolve({ id: `conf-${this.criados.length}` });
  }
}

describe('EntregaConferenciaAdaptador', () => {
  let conferencia: ConferenciaFalsa;
  let adaptador: EntregaConferenciaAdaptador;
  let loggerErro: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    loggerErro = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    conferencia = new ConferenciaFalsa();
    adaptador = new EntregaConferenciaAdaptador(conferencia);
  });

  afterEach(() => {
    adaptador.onModuleDestroy();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('entrega cria o documento da conferencia pelo caminho do upload', async () => {
    await adaptador.entregar(NOTA);

    expect(conferencia.criados).toEqual([
      {
        escritorioId: 'esc-1',
        nome: `nfse-${CHAVE}.xml`,
        xml: XML,
      },
    ]);
  });

  it('chave ja recebida: nao chama criar (entrega repetida nao duplica nem deixa conferencia vazia)', async () => {
    conferencia.jaRecebida = true;

    await adaptador.entregar(NOTA);
    await adaptador.entregar(NOTA);

    expect(conferencia.criados).toHaveLength(0);
  });

  it('falha transitoria: tenta de novo com atraso e entrega sem lancar', async () => {
    conferencia.falharCriar = 1;

    await adaptador.entregar(NOTA);
    expect(conferencia.criados).toHaveLength(0);

    await jest.advanceTimersByTimeAsync(30_000);
    expect(conferencia.criados).toHaveLength(1);
  });

  it('conferencia fora do ar muito tempo: esgota as tentativas, loga e nao lanca', async () => {
    const atrasos = [30_000, 120_000, 600_000, 3_600_000, 21_600_000];
    conferencia.erroForcado = new Error('banco fora do ar');

    await adaptador.entregar(NOTA);
    for (const atraso of atrasos) {
      await jest.advanceTimersByTimeAsync(atraso);
    }

    expect(loggerErro).toHaveBeenCalledWith(
      expect.stringContaining('esgotou as tentativas'),
    );
    expect(conferencia.criados).toHaveLength(0);
  });

  it('XML ilegivel: lanca sem chamar criar e sem agendar nova tentativa (falha nao e transitoria)', async () => {
    await expect(
      adaptador.entregar({ ...NOTA, xmlAutorizado: '<nada/>' }),
    ).rejects.toThrow();

    await jest.advanceTimersByTimeAsync(86_400_000);
    expect(conferencia.criados).toHaveLength(0);
  });

  it('desligar o modulo cancela as tentativas agendadas', async () => {
    conferencia.falharCriar = 1;
    await adaptador.entregar(NOTA);

    adaptador.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(3_600_000);

    expect(conferencia.criados).toHaveLength(0);
  });
});
