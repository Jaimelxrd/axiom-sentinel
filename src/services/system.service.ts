import { getOwnerPanelStorageStatus, getProductivityStorageStatus } from "../database/productivity.repository.js";
import { getGeminiAvailability } from "./gemini-health.service.js";
import { getSupabaseHealthSnapshot } from "./supabase-health.service.js";

let whatsappConnected = false;
const startedAt = Date.now();
let whatsappReconnects = 0;
let lastWhatsAppConnectedAt: Date | undefined;
let lastWhatsAppDisconnectedAt: Date | undefined;
let lastMessageReceivedAt: Date | undefined;
let lastMessageSentAt: Date | undefined;
let sessionAuthenticated = false;

export function setWhatsAppConnected(connected: boolean, authenticated?: boolean): void {
  if (connected && !whatsappConnected) {
    if (lastWhatsAppConnectedAt) whatsappReconnects += 1;
    lastWhatsAppConnectedAt = new Date();
  }
  if (!connected && whatsappConnected) lastWhatsAppDisconnectedAt = new Date();
  whatsappConnected = connected;
  if (authenticated !== undefined) sessionAuthenticated = authenticated;
}

export function setWhatsAppAuthenticated(authenticated: boolean): void {
  sessionAuthenticated = authenticated;
}

export function recordWhatsAppMessage(direction: "received" | "sent"): void {
  if (direction === "received") lastMessageReceivedAt = new Date();
  else lastMessageSentAt = new Date();
}

export function getInfrastructureSnapshot() {
  const memory = process.memoryUsage();
  const cpu = process.cpuUsage();
  return {
    startedAt: new Date(startedAt),
    uptimeSeconds: Math.max(0, Math.floor((Date.now() - startedAt) / 1_000)),
    version: process.env.npm_package_version ?? "não declarada no processo",
    runtime: `${process.release.name} ${process.version}`,
    environment: process.env.NODE_ENV ?? "não declarado",
    memoryRssMb: memory.rss / 1_048_576,
    heapUsedMb: memory.heapUsed / 1_048_576,
    cpuUserMs: cpu.user / 1_000,
    cpuSystemMs: cpu.system / 1_000,
    whatsappConnected,
    sessionAuthenticated,
    whatsappReconnects,
    lastWhatsAppConnectedAt,
    lastWhatsAppDisconnectedAt,
    lastMessageReceivedAt,
    lastMessageSentAt,
  };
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
  const checkStartedAt = performance.now();
  const databaseStatus = await getProductivityStorageStatus();
  const databaseCheckMs = performance.now() - checkStartedAt;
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
      `Verificação de dados: ${databaseCheckMs.toFixed(1)} ms (esta consulta)`,
    );
  }
  return lines.join("\n");
}

export async function getOwnerServiceSnapshot() {
  const checkStartedAt = performance.now();
  const [databaseStatus, ownerPanelStatus] = await Promise.all([
    getProductivityStorageStatus(),
    getOwnerPanelStorageStatus(),
  ]);
  return {
    infrastructure: getInfrastructureSnapshot(),
    database: {
      status: databaseStatus,
      ownerPanelStatus,
      configured: databaseStatus !== "not_configured",
      lastCheckLatencyMs: performance.now() - checkStartedAt,
      ...getSupabaseHealthSnapshot(),
      operations: {
        read: databaseStatus === "available" ? "verificada" : "não verificada",
        write: "não verificada",
      },
    },
    gemini: getGeminiAvailability(),
  };
}

export function getPingResult(startedAtNs: bigint): string {
  const elapsedMs = Number(process.hrtime.bigint() - startedAtNs) / 1_000_000;
  return [
    "◈ PONG",
    `Processamento interno até à resposta: ${elapsedMs.toFixed(1)} ms.`,
    "Latência Gemini e Supabase não medida por este comando.",
  ].join("\n");
}
