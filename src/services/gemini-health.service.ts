import { recordGeminiLimitAlert, recordServiceHealth } from "./owner-alert.service.js";

export type GeminiAvailability = "not_configured" | "not_tested" | "available" | "unavailable";

export interface GeminiHealthSnapshot {
  status: GeminiAvailability;
  checkedAt?: Date;
  lastSuccessAt?: Date;
  lastLatencyMs?: number;
  averageLatencyMs?: number;
  calls: number;
  successes: number;
  failures: number;
  latencySamples: number;
  lastError?: string;
  model: string;
}

let lastResult: GeminiHealthSnapshot = {
  status: "not_tested",
  calls: 0,
  successes: 0,
  failures: 0,
  latencySamples: 0,
  model: process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash",
};

export function recordGeminiResult(
  available: boolean,
  latencyMs?: number,
  error?: unknown,
): void {
  const measuredLatency = Number.isFinite(latencyMs) && latencyMs! >= 0 ? latencyMs : undefined;
  const calls = lastResult.calls + 1;
  const successes = lastResult.successes + Number(available);
  const failures = lastResult.failures + Number(!available);
  const measuredCount = lastResult.latencySamples + Number(measuredLatency !== undefined);
  const averageLatencyMs = measuredCount
    ? ((lastResult.averageLatencyMs ?? 0) * lastResult.latencySamples + (measuredLatency ?? 0)) / measuredCount
    : undefined;
  const rawError = error instanceof Error ? error.message : error === undefined ? undefined : String(error);
  const safeError = rawError
    ?.replace(/AIza[\w-]{20,}/g, "[redacted-api-key]")
    .replace(/((?:api[_-]?key|token|authorization|password)\s*[:=]\s*)[^\s,;]+/gi, "$1[redacted]")
    .slice(0, 240);
  lastResult = {
    ...lastResult,
    status: available ? "available" : "unavailable",
    checkedAt: new Date(),
    ...(available ? { lastSuccessAt: new Date() } : {}),
    ...(measuredLatency !== undefined ? { lastLatencyMs: measuredLatency, averageLatencyMs } : {}),
    calls,
    successes,
    failures,
    latencySamples: measuredCount,
    ...(safeError !== undefined ? { lastError: safeError } : available ? { lastError: undefined } : {}),
    model: process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash",
  };
  void recordServiceHealth("Gemini", available, available ? "A chamada mais recente terminou com sucesso." : "A chamada mais recente falhou.");
  if (!available) void recordGeminiLimitAlert(error);
}

export function getGeminiAvailability(): GeminiHealthSnapshot {
  if (!process.env.GEMINI_API_KEY?.trim()) return { ...lastResult, status: "not_configured" };
  return { ...lastResult };
}
