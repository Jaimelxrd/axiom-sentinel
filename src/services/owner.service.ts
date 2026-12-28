import {
  findOwnerUser,
  getAlertSetting,
  getBlockedUsers,
  getFeatureSettings,
  getOwnerActivityTotals,
  getOwnerFeatureStats,
  getOwnerStats,
  getOwnerUserStats,
  getRecentAdminEvents,
  isUserBlocked,
  setAlertSetting,
  setFeatureEnabled,
  setUserBlocked,
  writeAdminEvent,
} from "../database/productivity.repository.js";
import { getFeatureCapabilities, isConfiguredOwner } from "./capabilities.service.js";
import { getOwnerServiceSnapshot } from "./system.service.js";
import { setRuntimeAlertsEnabled } from "./owner-alert.service.js";
import { logInternalError, redactSensitiveText } from "./error-handler.service.js";

const FEATURE_LABELS: Record<string, string> = {
  chat: "Conversação IA",
  summarize: "Resumo",
  summarize_conversation: "Resumo de conversa",
  translate: "Tradução",
  web_search: "Pesquisa",
  programming: "Programação",
  transcribe_audio: "Transcrição",
  create_sticker: "Figurinhas",
  download_video: "Downloads",
  calculator: "Calculadora",
  task: "Tarefas",
  create_reminder: "Lembretes",
};
const FEATURE_KEYS = Object.keys(FEATURE_LABELS);

type PendingAdminAction =
  | { kind: "block" | "unblock"; jid: string; reason?: string; expiresAt: number }
  | { kind: "feature"; feature: string; enabled: boolean; expiresAt: number }
  | { kind: "alerts"; enabled: boolean; expiresAt: number };
const pendingActions = new Map<string, PendingAdminAction>();

export function isOwnerCommand(text: string | undefined): boolean {
  return /^!(?:admin|owner)(?:\s|$)/i.test(text?.trim() ?? "");
}

function duration(seconds: number): string {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  return [days ? `${days}d` : "", hours ? `${hours}h` : "", `${minutes}m`].filter(Boolean).join(" ");
}

function dateLabel(value: string | Date | undefined | null): string {
  if (!value) return "não registada";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "indisponível" : date.toLocaleString("pt-MZ", { timeZone: "Africa/Maputo" });
}

function serviceStatus(value: string): string {
  const labels: Record<string, string> = {
    available: "OPERACIONAL (verificado)",
    unavailable: "INDISPONÍVEL (falha observada)",
    not_configured: "NÃO CONFIGURADO",
    not_tested: "CONFIGURADO · NÃO VERIFICADO",
    schema_missing: "CONFIGURADO · ESQUEMA EM FALTA",
  };
  return labels[value] ?? value.toUpperCase();
}

async function renderStatus(): Promise<string> {
  const [snapshot, capabilities] = await Promise.all([
    getOwnerServiceSnapshot(),
    getFeatureCapabilities(process.env.OWNER_JID?.trim() ?? ""),
  ]);
  const { infrastructure, database, gemini } = snapshot;
  const geminiStatus = gemini.status === "available" ? "available"
    : gemini.status === "unavailable" ? "unavailable"
      : gemini.status;
  return [
    "◈ ADMIN · SAÚDE DOS SERVIÇOS",
    "",
    `WhatsApp: ${infrastructure.whatsappConnected ? "OPERACIONAL" : infrastructure.sessionAuthenticated ? "INDISPONÍVEL" : "NÃO AUTENTICADO"}`,
    `Sessão autenticada: ${infrastructure.sessionAuthenticated ? "sim" : "não confirmado"}`,
    `Reconexões: ${infrastructure.whatsappReconnects}`,
    `Ligação actual desde: ${dateLabel(infrastructure.lastWhatsAppConnectedAt)}`,
    `Última mensagem recebida: ${dateLabel(infrastructure.lastMessageReceivedAt)}`,
    `Última mensagem enviada: ${dateLabel(infrastructure.lastMessageSentAt)}`,
    "",
    `Gemini: ${serviceStatus(geminiStatus)}`,
    `Modelo configurado: ${gemini.model}`,
    `Latência última/média: ${gemini.lastLatencyMs === undefined ? "não medida" : `${gemini.lastLatencyMs.toFixed(1)} / ${gemini.averageLatencyMs?.toFixed(1) ?? "—"} ms`}`,
    `Chamadas: ${gemini.calls} · sucesso: ${gemini.successes} · falhas: ${gemini.failures}`,
    `Último sucesso: ${dateLabel(gemini.lastSuccessAt)}`,
    ...(gemini.lastError ? [`Último erro: ${redactSensitiveText(gemini.lastError)}`] : []),
    "",
    `Supabase: ${serviceStatus(database.status)}`,
    `Esquema do painel: ${serviceStatus(database.ownerPanelStatus)}`,
    `yt-dlp + FFmpeg: ${capabilities.videoDownload ? "disponíveis" : "indisponíveis"}`,
    `Biblioteca de figurinhas: ${capabilities.sticker ? "disponível" : "indisponível"}`,
    `Latência última/média: ${database.lastCheckLatencyMs.toFixed(1)} / ${database.averageLatencyMs?.toFixed(1) ?? "—"} ms`,
    `Verificações: ${database.checks} · falhas observadas: ${database.failures} · último sucesso: ${dateLabel(database.lastSuccessAt)}`,
    `Leitura: ${database.operations.read} · escrita: ${database.writeChecks ? `${database.writeChecks} verificadas, ${database.writeFailures} falhas` : database.operations.write}`,
    ...(database.lastWriteAt ? [`Última escrita observada: ${dateLabel(database.lastWriteAt)}`] : []),
    "",
    `Uptime: ${duration(infrastructure.uptimeSeconds)} · início: ${dateLabel(infrastructure.startedAt)}`,
    `Aplicação/runtime: ${infrastructure.version} · ${infrastructure.runtime}`,
    `Ambiente: ${infrastructure.environment}`,
    `Memória RSS/heap: ${infrastructure.memoryRssMb.toFixed(1)} / ${infrastructure.heapUsedMb.toFixed(1)} MB`,
    `CPU acumulada: utilizador ${infrastructure.cpuUserMs.toFixed(0)} ms · sistema ${infrastructure.cpuSystemMs.toFixed(0)} ms`,
    "CPU percentual: não disponível sem medição intervalada.",
  ].join("\n");
}

async function renderUsers(): Promise<string> {
  const [users, activity] = await Promise.all([getOwnerUserStats(), getOwnerActivityTotals()]);
  return [
    "◈ ADMIN · UTILIZADORES",
    `Total registado: ${users.total}`,
    `Activos hoje / 7 dias / 30 dias: ${users.activeToday} / ${users.active7Days} / ${users.active30Days}`,
    `Novos hoje / esta semana / este mês: ${users.newToday} / ${users.newThisWeek} / ${users.newThisMonth}`,
    `Mensagens recebidas registadas: ${activity.received}`,
    `Mensagens enviadas registadas: ${activity.sent}`,
    `Conversas iniciadas (primeiro contacto): ${activity.conversationsStarted}`,
    "Mensagens e conversas só contam desde a instalação da instrumentação.",
    "",
    "Últimas actividades:",
    ...(users.recent.length
      ? users.recent.map((user) => `• ${user.display_name ?? "sem nome"} · ${dateLabel(user.last_seen_at)}`)
      : ["• Sem actividade registada."]),
    "",
    "Pesquisa: !admin user <JID> · Bloqueados: !admin blocked",
  ].join("\n");
}

async function renderFeatures(): Promise<string> {
  const [stats, settings, capabilities] = await Promise.all([
    getOwnerFeatureStats(),
    getFeatureSettings(),
    getFeatureCapabilities(process.env.OWNER_JID?.trim() ?? ""),
  ]);
  const configured: Record<string, boolean> = {
    chat: capabilities.geminiConfigured,
    summarize: capabilities.geminiConfigured,
    summarize_conversation: capabilities.geminiConfigured,
    translate: capabilities.geminiConfigured,
    web_search: capabilities.webSearchConfigured,
    programming: capabilities.geminiConfigured,
    transcribe_audio: capabilities.transcription,
    create_sticker: capabilities.sticker,
    download_video: capabilities.videoDownload,
    calculator: true,
    task: capabilities.productivityStorage,
    create_reminder: capabilities.productivityStorage,
  };
  const metrics = new Map(stats.map((item) => [item.feature, item]));
  const ranked = stats.filter((item) => item.completed + item.failed > 0);
  const most = ranked[0];
  const least = ranked.at(-1);
  const lines = ["◈ ADMIN · FUNCIONALIDADES"];
  for (const feature of FEATURE_KEYS) {
    const metric = metrics.get(feature);
    const enabled = settings[feature] !== false;
    lines.push(`• ${FEATURE_LABELS[feature]}: ${enabled ? "ACTIVA" : "DESACTIVADA"} · ${configured[feature] ? "configurada" : "indisponível neste ambiente"} · ${metric ? `${metric.completed} sucesso, ${metric.failed} falhas${metric.successRate === null ? "" : ` · ${metric.successRate.toFixed(1)}%`}` : "sem utilizações registadas"}`);
  }
  lines.push("", `Mais usada: ${most ? FEATURE_LABELS[most.feature] ?? most.feature : "sem dados"}`);
  lines.push(`Menos usada (entre as registadas): ${least ? FEATURE_LABELS[least.feature] ?? least.feature : "sem dados"}`);
  lines.push(`Operações concluídas/falhadas: ${stats.reduce((sum, item) => sum + item.completed, 0)} / ${stats.reduce((sum, item) => sum + item.failed, 0)}`);
  lines.push("Para alterar: !admin feature <chave> on|off");
  lines.push(`Chaves: ${FEATURE_KEYS.join(", ")}`);
  return lines.join("\n");
}

async function renderUser(identifier: string): Promise<string> {
  const result = await findOwnerUser(identifier);
  if (!result.profile) return "Não encontrei um utilizador com esse identificador.";
  const profile = result.profile;
  return [
    "◈ ADMIN · PERFIL DO UTILIZADOR",
    `JID consultado: ${profile.user_jid}`,
    `Nome: ${profile.display_name ?? "não definido"}`,
    `Primeiro contacto: ${dateLabel(profile.created_at)}`,
    `Última actividade: ${dateLabel(profile.last_seen_at)}`,
    `Acesso: ${profile.blocked_at ? `BLOQUEADO desde ${dateLabel(profile.blocked_at)}` : "activo"}`,
    ...(profile.block_reason ? [`Motivo registado: ${profile.block_reason}`] : []),
    `Mensagens recebidas/enviadas registadas: ${result.activity.received} / ${result.activity.sent}`,
    `Conversas iniciais registadas: ${result.activity.conversationsStarted}`,
    `Utilizações: ${result.usage.reduce((sum, item) => sum + item.completed + item.failed, 0)}`,
    ...(result.usage.length ? ["Por funcionalidade:", ...result.usage.map((item) => `• ${FEATURE_LABELS[item.feature] ?? item.feature}: ${item.completed} sucesso, ${item.failed} falhas`)] : ["Sem operações registadas."]),
  ].join("\n");
}

async function renderEvents(kind: "errors" | "logs"): Promise<string> {
  const events = await getRecentAdminEvents(kind === "errors" ? "error" : undefined);
  return [
    kind === "errors" ? "◈ ADMIN · FALHAS RECENTES" : "◈ ADMIN · EVENTOS RECENTES",
    ...(events.length
      ? events.map((event) => `• ${dateLabel(event.created_at)} · ${event.severity.toUpperCase()} · ${event.event_type}: ${event.detail}`)
      : ["Ainda não existem eventos administrativos persistidos."]),
  ].join("\n");
}

async function renderDashboard(): Promise<string> {
  const [snapshotResult, statsResult, activityResult] = await Promise.allSettled([
    getOwnerServiceSnapshot(),
    getOwnerStats(),
    getOwnerActivityTotals(),
  ]);
  const snapshot = snapshotResult.status === "fulfilled" ? snapshotResult.value : undefined;
  const stats = statsResult.status === "fulfilled" ? statsResult.value : undefined;
  const activity = activityResult.status === "fulfilled" ? activityResult.value : undefined;
  return [
    "◈ AXIOM SENTINEL",
    "OWNER CONTROL PANEL",
    "",
    `WhatsApp: ${snapshot ? snapshot.infrastructure.whatsappConnected ? "OPERACIONAL" : "INDISPONÍVEL" : "não verificado"}`,
    `Gemini: ${snapshot ? serviceStatus(snapshot.gemini.status) : "não verificado"}`,
    `Supabase: ${snapshot ? serviceStatus(snapshot.database.status) : "não verificado"}`,
    ...(snapshot ? [`Esquema do painel: ${serviceStatus(snapshot.database.ownerPanelStatus)}`] : []),
    ...(snapshot ? [`Uptime: ${duration(snapshot.infrastructure.uptimeSeconds)} · memória: ${snapshot.infrastructure.memoryRssMb.toFixed(1)} MB`] : []),
    "",
    ...(stats ? [`Utilizadores: ${stats.users}`, `Operações registadas: ${stats.operations} · tarefas: ${stats.tasks} · lembretes pendentes: ${stats.pendingReminders}`] : ["Métricas persistidas: indisponíveis (verifica ligação, permissões e migration)."]),
    ...(activity ? [`Mensagens recebidas/enviadas: ${activity.received} / ${activity.sent}`] : ["Contagem de mensagens: indisponível."]),
    "Nota: métricas de mensagens começam na instalação da nova instrumentação.",
    "",
    "!admin status · users · features · services · errors · logs",
    "!admin user <JID> · blocked · alerts · help",
  ].join("\n");
}

function requireOwner(ownerJid: string): void {
  if (!isConfiguredOwner(ownerJid)) throw new Error("Sem autorização para executar este comando.");
}

async function executeConfirmed(ownerJid: string): Promise<string> {
  const pending = pendingActions.get(ownerJid);
  pendingActions.delete(ownerJid);
  if (!pending || pending.expiresAt < Date.now()) return "Não há acção administrativa pendente ou a confirmação expirou.";
  if (pending.kind === "block" || pending.kind === "unblock") {
    const user = await findOwnerUser(pending.jid);
    if (!user.profile) return "Não encontrei esse utilizador. Nenhuma alteração foi feita.";
    const currentlyBlocked = await isUserBlocked(pending.jid);
    if (pending.kind === "block" && currentlyBlocked) return "Esse utilizador já está bloqueado. Nenhuma alteração foi feita.";
    if (pending.kind === "unblock" && !currentlyBlocked) return "Esse utilizador já está activo. Nenhuma alteração foi feita.";
    await setUserBlocked(pending.jid, pending.kind === "block", pending.reason);
    await writeAdminEvent(`user_${pending.kind}`, `Acesso ${pending.kind === "block" ? "bloqueado" : "desbloqueado"}.`, "warning", pending.jid);
    return `Acesso do utilizador ${pending.kind === "block" ? "bloqueado" : "desbloqueado"}.`;
  }
  if (pending.kind === "feature") {
    await setFeatureEnabled(pending.feature, pending.enabled, ownerJid);
    await writeAdminEvent("feature_changed", `${pending.feature}: ${pending.enabled ? "activada" : "desactivada"}.`, "warning");
    return `Funcionalidade ${pending.feature} ${pending.enabled ? "activada" : "desactivada"}.`;
  }
  if (pending.kind !== "alerts") return "Acção administrativa inválida.";
  await setAlertSetting(pending.enabled);
  setRuntimeAlertsEnabled(pending.enabled);
  await writeAdminEvent("alerts_changed", `Alertas administrativos ${pending.enabled ? "activados" : "desactivados"}.`, "warning");
  return `Alertas administrativos ${pending.enabled ? "activados" : "desactivados"}.`;
}

export async function runOwnerCommand(ownerJid: string, rawCommand: string): Promise<string> {
  requireOwner(ownerJid);
  const command = rawCommand.trim().replace(/^!(?:admin|owner)\s*/i, "").trim();
  const [action = "", ...args] = command.split(/\s+/);
  const normalized = action.toLowerCase();
  if (!normalized) return renderDashboard();
  if (normalized === "help") {
    return ["◈ ADMIN · AJUDA", "!admin — painel", "!admin status|services — saúde", "!admin users — utilização e actividade", "!admin features — métricas e disponibilidade", "!admin errors|logs — registos recentes", "!admin user <JID> — consultar utilizador", "!admin blocked — utilizadores bloqueados", "!admin block|unblock <JID> [motivo] — exige !admin confirm", "!admin feature <chave> on|off — exige confirmação", "!admin alerts [on|off] — estado ou alteração confirmada", "!admin confirm|cancel — confirmar/cancelar acção pendente"].join("\n");
  }
  if (normalized === "confirm") return executeConfirmed(ownerJid);
  if (normalized === "cancel") {
    pendingActions.delete(ownerJid);
    return "Acção administrativa pendente cancelada.";
  }
  if (normalized === "status" || normalized === "services") return renderStatus();
  if (normalized === "users") return renderUsers();
  if (normalized === "features") return renderFeatures();
  if (normalized === "errors" || normalized === "logs") return renderEvents(normalized);
  if (normalized === "user") {
    if (!args[0]) return "Uso: !admin user <JID>";
    return renderUser(args[0]);
  }
  if (normalized === "blocked") {
    const users = await getBlockedUsers();
    return ["◈ ADMIN · UTILIZADORES BLOQUEADOS", ...(users.length ? users.map((user) => `• ${user.display_name ?? "sem nome"} · ${user.user_jid} · ${dateLabel(user.blocked_at)}`) : ["Não há utilizadores bloqueados."])].join("\n");
  }
  if (normalized === "block" || normalized === "unblock") {
    const jid = args[0]?.trim().toLowerCase();
    if (!jid || !/@(?:s\.whatsapp\.net|lid)$/.test(jid)) return "Uso: !admin block|unblock <JID> [motivo]. O JID tem de ser canónico.";
    if (jid === ownerJid.toLowerCase()) return "O proprietário não pode bloquear a própria conta.";
    pendingActions.set(ownerJid, { kind: normalized, jid, reason: args.slice(1).join(" ") || undefined, expiresAt: Date.now() + 120_000 });
    return `Confirma ${normalized === "block" ? "o bloqueio" : "o desbloqueio"} de ${jid}? Responde !admin confirm nos próximos 2 minutos ou !admin cancel.`;
  }
  if (normalized === "feature") {
    const feature = args[0];
    const state = args[1]?.toLowerCase();
    if (!feature || !FEATURE_KEYS.includes(feature) || (state !== "on" && state !== "off")) return `Uso: !admin feature <chave> on|off. Chaves: ${FEATURE_KEYS.join(", ")}`;
    pendingActions.set(ownerJid, { kind: "feature", feature, enabled: state === "on", expiresAt: Date.now() + 120_000 });
    return `Confirma ${state === "on" ? "activar" : "desactivar"} ${FEATURE_LABELS[feature]}? Responde !admin confirm ou !admin cancel.`;
  }
  if (normalized === "alerts") {
    const state = args[0]?.toLowerCase();
    if (!state) return `Alertas administrativos: ${await getAlertSetting() ? "activados" : "desactivados"}. Usa !admin alerts on|off para alterar.`;
    if (state !== "on" && state !== "off") return "Uso: !admin alerts on|off";
    pendingActions.set(ownerJid, { kind: "alerts", enabled: state === "on", expiresAt: Date.now() + 120_000 });
    return `Confirma ${state === "on" ? "activar" : "desactivar"} os alertas administrativos? Responde !admin confirm ou !admin cancel.`;
  }
  return "Comando administrativo desconhecido. Usa !admin help.";
}

export async function getOwnerDashboard(): Promise<string> {
  return renderDashboard();
}

export async function notifyOwnerServiceTransition(
  socket: { sendMessage(jid: string, content: { text: string }): Promise<unknown> },
  service: string,
  available: boolean,
): Promise<void> {
  const ownerJid = process.env.OWNER_JID?.trim();
  if (!ownerJid || !isConfiguredOwner(ownerJid)) return;
  try {
    const enabled = await getAlertSetting();
    if (!enabled) return;
    await socket.sendMessage(ownerJid, { text: `◈ AXIOM ALERT · ${service}\nEstado: ${available ? "normalizado" : "indisponível"}.` });
  } catch (error) {
    logInternalError("owner-alert-send", error);
  }
}
