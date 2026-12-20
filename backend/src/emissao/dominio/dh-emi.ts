const BRASILIA_MS = 3 * 60 * 60 * 1000;
const FOLGA_RELOGIO_MS = 60 * 1000;

// NAO VERIFICADO: a Sefin rejeita data futura. Recua 60 s para absorver diferenca de relogio.
export function dhEmiDe(agora: Date): string {
  return formatarDhEmi(new Date(agora.getTime() - FOLGA_RELOGIO_MS));
}

// Brasilia fixo em -03:00, sem horario de verao. Aritmetica em UTC: independe do fuso do processo.
export function formatarDhEmi(data: Date): string {
  const emBrasilia = new Date(data.getTime() - BRASILIA_MS).toISOString();
  return `${emBrasilia.slice(0, 19)}-03:00`;
}
