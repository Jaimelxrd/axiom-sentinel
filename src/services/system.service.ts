import { getProductivityStorageStatus } from "../database/productivity.repository.js";
import { getGeminiAvailability } from "./gemini-health.service.js";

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
  const databaseStatus = await getProductivityStorageStatus();
  const gemini = getGeminiAvailability();
  const uptimeSeconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1_000));
  const geminiLabel = {
    not_configured: "não configurado",
    not_tested: "configurado · ainda não testado",
    available: `última chamada bem-sucedida às ${gemini.checkedAt?.toLocaleTimeString("pt-MZ")}`,
    unavailable: `indisponível · última chamada falhou às ${gemini.checkedAt?.toLocaleTimeString("pt-MZ")}`,
  }[gemini.status];
  const databaseLabel = {
    not_configured: "não configurado",
    available: "disponível · ligação e tabelas verificadas",
    schema_missing: "configurado · tabelas de produtividade em falta",
    unavailable: "configurado · ligação ou permissões indisponíveis",
  }[databaseStatus];
  const lines = [
    "◈ ESTADO DO SISTEMA",
    "",
    `WhatsApp: ${whatsappConnected ? "ligado · conexão confirmada" : "desligado"}`,
    `Gemini: ${geminiLabel}`,
    `Dados: ${databaseLabel}`,
  ];
  if (owner) {
    lines.push(
      "",
      `Tempo activo: ${formatUptime(uptimeSeconds)}`,
      "Diagnóstico: sem credenciais ou dados individuais nesta resposta.",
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
