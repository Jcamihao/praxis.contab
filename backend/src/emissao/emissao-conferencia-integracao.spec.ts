import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ConferenciaService } from '../conferencia';
import type { OperacaoRtc, ResultadoRtc, RtcFacade } from '../integracao-rtc';
import {
  BancoEmissaoReal,
  type EscritorioReal,
} from '../../test/apoio/banco-real-emissao';
import { EntregaConferenciaAdaptador } from './infra/conferencia/entrega-conferencia-adaptador';

// Integração real: adaptador da entrega + ConferenciaService + Postgres do compose.
// Prova o item do plano: a nota autorizada vira documento da conferencia do cliente,
// calculado pela fila da propria Conferencia, sem duplicar na entrega repetida.
jest.setTimeout(60000);

const FIXTURES = join(__dirname, '..', '..', 'test', 'fixtures', 'xml');
const XML = readFileSync(join(FIXTURES, 'nfse-nacional.xml'), 'utf8');
const CHAVE = 'NFS43051082112345678000195000000000000126110000000011';
const CNPJ_EMITENTE = '12345678000195';

const banco = new BancoEmissaoReal();
const escritorios: EscritorioReal[] = [];

// Calculadora falsa no lugar da RtcFacade (mesma ideia do spec do modulo conferencia).
class RtcFalsa {
  calcular(op: OperacaoRtc): Promise<ResultadoRtc> {
    return Promise.resolve({
      calculadora: 'SIMPLES_NACIONAL',
      versao: '0.0.6',
      itens: op.itens.map((i) => ({
        numero: i.numero,
        estado: 'SIMULADO',
        vCbs: '8.80',
        vIbs: '0.10',
      })),
    });
  }
  validarClassificacao(): Promise<never[]> {
    return Promise.resolve([]);
  }
}

type Servico = {
  conferencia: ConferenciaService;
  entrega: EntregaConferenciaAdaptador;
};

function montarServico(): Servico {
  const conferencia = new ConferenciaService(
    banco.tenantApp,
    new RtcFalsa() as unknown as RtcFacade,
    { esperaRetryMs: 10 },
  );
  return { conferencia, entrega: new EntregaConferenciaAdaptador(conferencia) };
}

async function preparar(): Promise<{ e: EscritorioReal; clienteId: string }> {
  const e = await banco.criarEscritorio();
  escritorios.push(e);
  const clienteId = randomUUID();
  await banco.tenantOwner.comEscritorio(e.id, (tx) =>
    tx.cliente.create({
      data: {
        id: clienteId,
        escritorioId: e.id,
        cnpj: CNPJ_EMITENTE,
        razaoSocial: 'EMPRESA FICTICIA BETA LTDA',
        crt: 1,
        uf: 'RS',
        codigoUf: 43,
        municipio: 4305108,
        pIBSSN: '1.25',
        pCBSSN: '2.75',
        cAtivSN: '1',
      },
    }),
  );
  return { e, clienteId };
}

afterAll(async () => {
  for (const e of escritorios) {
    await banco.tenantOwner.comEscritorio(e.id, async (tx) => {
      await tx.conferenciaItem.deleteMany();
      await tx.documento.deleteMany();
      await tx.conferencia.deleteMany();
      await tx.cliente.deleteMany();
      await tx.emissaoDocumento.deleteMany();
      await tx.emissaoPedido.deleteMany();
      await tx.emissaoSequencia.deleteMany();
      await tx.escritorio.deleteMany();
    });
  }
  await banco.desconectar();
});

describe('entrega da nota autorizada (Conferencia e banco reais)', () => {
  it('nota autorizada vira documento NFSE da conferencia do cliente, calculado', async () => {
    const { e, clienteId } = await preparar();
    const { conferencia, entrega } = montarServico();

    await entrega.entregar({
      escritorioId: e.id,
      clienteId,
      xmlAutorizado: XML,
    });
    await conferencia.aguardarFila();

    const documentos = await banco.tenantApp.comEscritorio(e.id, (tx) =>
      tx.documento.findMany({
        select: {
          chaveAcesso: true,
          tipo: true,
          status: true,
          clienteId: true,
          nomeArquivo: true,
        },
      }),
    );
    expect(documentos).toEqual([
      {
        chaveAcesso: CHAVE,
        tipo: 'NFSE',
        status: 'calculado',
        clienteId,
        nomeArquivo: `nfse-${CHAVE}.xml`,
      },
    ]);

    const conferenciaReal = await banco.tenantApp.comEscritorio(e.id, (tx) =>
      tx.conferencia.findMany({ select: { status: true } }),
    );
    expect(conferenciaReal).toEqual([{ status: 'concluida' }]);
  });

  it('entrega repetida nao duplica o documento nem abre conferencia vazia', async () => {
    const { e, clienteId } = await preparar();
    const { conferencia, entrega } = montarServico();
    const nota = { escritorioId: e.id, clienteId, xmlAutorizado: XML };

    await entrega.entregar(nota);
    await conferencia.aguardarFila();
    await entrega.entregar(nota);
    await entrega.entregar(nota);
    await conferencia.aguardarFila();

    const contagens = await banco.tenantApp.comEscritorio(e.id, async (tx) => ({
      documentos: await tx.documento.count(),
      conferencias: await tx.conferencia.count(),
    }));
    expect(contagens).toEqual({ documentos: 1, conferencias: 1 });
  });
});
