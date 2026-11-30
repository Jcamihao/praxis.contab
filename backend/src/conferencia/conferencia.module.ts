import { Module } from '@nestjs/common';
import { validarEnv } from '../env';
import { RtcFacade } from '../integracao-rtc';
import { ConferenciaService, OPCOES_CONFERENCIA } from './conferencia.service';

// A RtcFacade é montada com as URLs validadas do ambiente (só nomes de variável em erro).
@Module({
  providers: [
    ConferenciaService,
    {
      provide: RtcFacade,
      useFactory: () => {
        const env = validarEnv();
        return new RtcFacade({
          regimeRegularUrl: env.RTC_REGIME_REGULAR_URL,
          simplesNacionalUrl: env.RTC_SIMPLES_NACIONAL_URL,
        });
      },
    },
    // Espera entre as duas tentativas de cálculo quando a calculadora está fora do ar.
    { provide: OPCOES_CONFERENCIA, useValue: { esperaRetryMs: 1000 } },
  ],
  exports: [ConferenciaService],
})
export class ConferenciaModule {}
