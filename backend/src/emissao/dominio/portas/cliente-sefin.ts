// Porta do cliente da Sefin. Sem import de pacote nem de Node: so tipos do dominio.
export type ContextoCertificado = { escritorioId: string; clienteId: string };

export type ResultadoEnvio =
  | { tipo: 'AUTORIZADA'; chaveAcesso: string; xml: string }
  | { tipo: 'REJEITADA'; motivos: string[] }
  | { tipo: 'INCERTA' };

export type ResultadoEvento =
  | { tipo: 'ACEITO'; xml: string }
  | { tipo: 'REJEITADO'; motivos: string[] }
  | { tipo: 'INCERTO' };

export type ConsultaDps =
  { existe: false } | { existe: true; chaveAcesso: string; xml: string };

// Confirmado = a Sefin tem evento de cancelamento registrado para a chave.
// Falha de rede/ilegivel lanca erro (como consultarPorDps): sem consulta nao ha confirmacao.
export type ConsultaEventoCancelamento = { confirmado: boolean };

export interface ClienteSefin {
  enviarDps(
    xmlAssinado: string,
    c: ContextoCertificado,
  ): Promise<ResultadoEnvio>;
  consultarPorDps(idDps: string, c: ContextoCertificado): Promise<ConsultaDps>;
  enviarEvento(
    chaveAcesso: string,
    xmlAssinado: string,
    c: ContextoCertificado,
  ): Promise<ResultadoEvento>;
  consultarEventoCancelamento(
    chaveAcesso: string,
    c: ContextoCertificado,
  ): Promise<ConsultaEventoCancelamento>;
}
