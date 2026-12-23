import type { ClienteSefin } from '../../dominio/portas/cliente-sefin';
import { SefinNaoConfigurada } from '../../dominio/erros';

// Usado quando EMISSAO_SEFIN_URL esta ausente: a subida segue, so o uso falha, sem citar valor.
export class ClienteSefinNaoConfigurado implements ClienteSefin {
  enviarDps(): never {
    throw new SefinNaoConfigurada();
  }

  consultarPorDps(): never {
    throw new SefinNaoConfigurada();
  }

  enviarEvento(): never {
    throw new SefinNaoConfigurada();
  }

  consultarEventoCancelamento(): never {
    throw new SefinNaoConfigurada();
  }
}
