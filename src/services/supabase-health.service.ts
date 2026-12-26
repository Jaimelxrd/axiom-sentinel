import type { ProductivityStorageStatus } from "../database/productivity.repository.js";

let checks = 0;
let failures = 0;
let latencyTotalMs = 0;
let lastLatencyMs: number | undefined;
let lastSuccessAt: Date | undefined;
let lastStatus: ProductivityStorageStatus | undefined;
let writeChecks = 0;
let writeFailures = 0;
let lastWriteAt: Date | undefined;

export function recordSupabaseCheck(status: ProductivityStorageStatus, latencyMs: number): void {
  checks += 1;
  lastStatus = status;
  lastLatencyMs = latencyMs;
  latencyTotalMs += latencyMs;
  if (status === "available") lastSuccessAt = new Date();
  if (status === "unavailable" || status === "schema_missing") failures += 1;
}

export function recordSupabaseWrite(available: boolean): void {
  writeChecks += 1;
  lastWriteAt = new Date();
  if (!available) writeFailures += 1;
}

export function getSupabaseHealthSnapshot() {
  return {
    checks,
    failures,
    lastLatencyMs,
    averageLatencyMs: checks ? latencyTotalMs / checks : undefined,
    lastSuccessAt,
    lastStatus,
    writeChecks,
    writeFailures,
    lastWriteAt,
  };
}
