import { getAlertSetting } from "../database/productivity.repository.js";
import { logInternalError, redactSensitiveText } from "./error-handler.service.js";

interface AlertSocket {
  sendMessage(jid: string, content: { text: string }): Promise<unknown>;
}

let socket: AlertSocket | undefined;
let runtimeAlertsEnabled = true;
const lastStates = new Map<string, boolean>();
const lastSentAt = new Map<string, number>();
const consecutiveFeatureFailures = new Map<string, number>();
const alertedFeatures = new Set<string>();
const ALERT_COOLDOWN_MS = 5 * 60_000;

export function setOwnerAlertSocket(value: AlertSocket): void {
  socket = value;
}

export function setRuntimeAlertsEnabled(enabled: boolean): void {
  runtimeAlertsEnabled = enabled;
}

async function sendOwnerAlert(key: string, title: string, detail: string): Promise<void> {
  const ownerJid = process.env.OWNER_JID?.trim();
  if (!ownerJid || !/@(?:s\.whatsapp\.net|lid)$/i.test(ownerJid) || !socket) return;
  try {
    try {
      runtimeAlertsEnabled = await getAlertSetting();
    } catch {
      // Keep the last known setting so a Supabase outage can still be alerted.
    }
    if (!runtimeAlertsEnabled) return;
    const now = Date.now();
    const previous = lastSentAt.get(key) ?? 0;
    if (now - previous < ALERT_COOLDOWN_MS) return;
    lastSentAt.set(key, now);
    const safeTitle = redactSensitiveText(title).slice(0, 120);
    const safeDetail = redactSensitiveText(detail).slice(0, 600);
    await socket.sendMessage(ownerJid, { text: `◈ AXIOM ALERT · ${safeTitle}\n${safeDetail}` });
  } catch (error) {
    logInternalError("owner-alert-send", error);
  }
}

export async function recordServiceHealth(service: string, available: boolean, detail: string): Promise<void> {
  const previous = lastStates.get(service);
  lastStates.set(service, available);
  if (previous === undefined) {
    if (!available) await sendOwnerAlert(service, `${service} indisponível`, detail);
    return;
  }
  if (previous === available) return;
  await sendOwnerAlert(service, available ? `${service} normalizado` : `${service} indisponível`, detail);
}

export async function recordFeatureResult(feature: string, successful: boolean): Promise<void> {
  if (successful) {
    consecutiveFeatureFailures.set(feature, 0);
    if (alertedFeatures.delete(feature)) {
      await sendOwnerAlert(`feature:${feature}`, `${feature} normalizada`, "A funcionalidade voltou a concluir operações.");
    }
    return;
  }
  const failures = (consecutiveFeatureFailures.get(feature) ?? 0) + 1;
  consecutiveFeatureFailures.set(feature, failures);
  if (failures >= 3 && !alertedFeatures.has(feature)) {
    alertedFeatures.add(feature);
    await sendOwnerAlert(`feature:${feature}`, `Falhas consecutivas · ${feature}`, `Foram observadas ${failures} operações falhadas consecutivas.`);
  }
}

export async function recordGeminiLimitAlert(error: unknown): Promise<void> {
  const text = error instanceof Error ? error.message : String(error ?? "");
  if (/\b429\b|quota|rate.?limit|resource.?exhausted/i.test(text)) {
    await sendOwnerAlert("gemini:limit", "Limite Gemini detectado", "Uma chamada recente foi recusada por limite de utilização. O detalhe bruto da resposta não foi incluído.");
  }
}
