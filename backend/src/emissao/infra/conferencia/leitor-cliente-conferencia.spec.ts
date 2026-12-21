import { ClientesService } from '../../../conferencia';
import { PrismaService, TenantPrismaService } from '../../../prisma';
import {
  criarEscritorioComCliente,
  desconectarEmissaoDeTeste,
  limparEmissaoDeTeste,
} from '../../../../test/apoio/emissao-apoio';
import { LeitorClienteConferencia } from './leitor-cliente-conferencia';

jest.setTimeout(30000);

describe('LeitorClienteConferencia (banco real)', () => {
  const app = new PrismaService();
  const clientes = new ClientesService(new TenantPrismaService(app));
  const leitor = new LeitorClienteConferencia(clientes);

  afterAll(async () => {
    await limparEmissaoDeTeste();
    await app.$disconnect();
    await desconectarEmissaoDeTeste();
  });

  it('le so pela interface publica da conferencia e devolve so o necessario', async () => {
    const e = await criarEscritorioComCliente('12345678000195');
    const espiao = jest.spyOn(clientes, 'obter');

    const cliente = await leitor.obter(e.id, e.clienteId);

    expect(espiao).toHaveBeenCalledWith(e.id, e.clienteId);
    expect(cliente).toEqual({
      cnpj: '12345678000195',
      municipio: 3550308,
      crt: 1,
    });
    espiao.mockRestore();
  });

  it('cliente de outro escritorio devolve null', async () => {
    const dono = await criarEscritorioComCliente('12345678000195');
    const outro = await criarEscritorioComCliente('12345678000195');

    expect(await leitor.obter(outro.id, dono.clienteId)).toBeNull();
  });

  it('cliente inexistente devolve null', async () => {
    const e = await criarEscritorioComCliente('12345678000195');

    expect(
      await leitor.obter(e.id, '00000000-0000-4000-8000-000000000000'),
    ).toBeNull();
  });
});
