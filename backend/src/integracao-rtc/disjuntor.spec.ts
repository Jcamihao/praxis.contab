import { DisjuntorRtc } from './disjuntor';
import { RtcContratoError, RtcIndisponivelError } from './erros';

describe('DisjuntorRtc', () => {
  it('abre após falhas, bloqueia chamadas e fecha após teste bem-sucedido', async () => {
    let agora = 0;
    const disjuntor = new DisjuntorRtc('REGIME_REGULAR', () => agora, 2, 100);
    const chamada = jest
      .fn()
      .mockRejectedValue(new RtcIndisponivelError('REGIME_REGULAR'));
    await expect(disjuntor.executar(chamada)).rejects.toBeInstanceOf(
      RtcIndisponivelError,
    );
    await expect(disjuntor.executar(chamada)).rejects.toBeInstanceOf(
      RtcIndisponivelError,
    );
    await expect(disjuntor.executar(chamada)).rejects.toBeInstanceOf(
      RtcIndisponivelError,
    );
    expect(chamada).toHaveBeenCalledTimes(2);
    agora = 100;
    chamada.mockResolvedValue('ok');
    await expect(disjuntor.executar(chamada)).resolves.toBe('ok');
    await expect(disjuntor.executar(chamada)).resolves.toBe('ok');
    expect(chamada).toHaveBeenCalledTimes(4);
  });

  it('sucesso antigo não fecha o circuito aberto por falhas concorrentes', async () => {
    const disjuntor = new DisjuntorRtc('REGIME_REGULAR', () => 1, 1, 100);
    let concluir!: (valor: string) => void;
    const antiga = disjuntor.executar(
      () =>
        new Promise<string>((resolve) => {
          concluir = resolve;
        }),
    );
    await expect(
      disjuntor.executar(() =>
        Promise.reject(new RtcIndisponivelError('REGIME_REGULAR')),
      ),
    ).rejects.toBeInstanceOf(RtcIndisponivelError);
    concluir('ok');
    await antiga;
    const chamada = jest.fn(() => Promise.resolve('ok'));
    await expect(disjuntor.executar(chamada)).rejects.toBeInstanceOf(
      RtcIndisponivelError,
    );
    expect(chamada).not.toHaveBeenCalled();
  });

  it('erros de contrato não abrem o circuito', async () => {
    const disjuntor = new DisjuntorRtc('REGIME_REGULAR', () => 0, 1);
    const chamada = jest
      .fn()
      .mockRejectedValue(new RtcContratoError('REGIME_REGULAR', 400, []));
    await expect(disjuntor.executar(chamada)).rejects.toBeInstanceOf(
      RtcContratoError,
    );
    await expect(disjuntor.executar(chamada)).rejects.toBeInstanceOf(
      RtcContratoError,
    );
    expect(chamada).toHaveBeenCalledTimes(2);
  });
});
