import { isProductivityStorageAvailable } from "../database/productivity.repository.js";

let whatsappConnected = false;
const startedAt = Date.now();

export function setWhatsAppConnected(connected: boolean): void {
  whatsappConnected = connected;
}

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  return [days ? `${days}d` : "", hours ? `${hours}h` : "", `${minutes}m`]
    .filter(Boolean)
    .join(" ");
}

export async function getSystemStatus(owner = false): Promise<string> {
  const databaseReady = await isProductivityStorageAvailable();
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const uptimeSeconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1_000));
  const lines = [
    "◈ SYSTEM STATUS",
    "",
    `WhatsApp: ${whatsappConnected ? "ligado" : "desligado"}`,
    `Gemini: ${geminiConfigured ? "configurado (API não testada nesta consulta)" : "sem configuração"}`,
    `Supabase: ${databaseReady ? "ligado; esquema de produtividade disponível" : "indisponível ou migração em falta"}`,
    `Uptime: ${formatUptime(uptimeSeconds)}`,
  ];
  if (owner) {
    lines.push(
      "",
      "Diagnóstico: estado de configuração verificado; nenhuma credencial é apresentada.",
      `Modelo Gemini configurado: ${process.env.GEMINI_MODEL?.trim() || "modelo predefinido"}`,
    );
  }
  return lines.join("\n");
}

export function getPingResult(startedAtNs: bigint): string {
  const elapsedMs = Number(process.hrtime.bigint() - startedAtNs) / 1_000_000;
  return [
    "◈ PONG",
    `Processamento interno até à resposta: ${elapsedMs.toFixed(1)} ms.`,
    "Latência Gemini e Supabase não medida por este comando.",
  ].join("\n");
}
