export type GeminiAvailability = "not_configured" | "not_tested" | "available" | "unavailable";

let lastResult: { available: boolean; checkedAt: Date } | undefined;

export function recordGeminiResult(available: boolean): void {
  lastResult = { available, checkedAt: new Date() };
}

export function getGeminiAvailability(): {
  status: GeminiAvailability;
  checkedAt?: Date;
} {
  if (!process.env.GEMINI_API_KEY?.trim()) return { status: "not_configured" };
  if (!lastResult) return { status: "not_tested" };
  return {
    status: lastResult.available ? "available" : "unavailable",
    checkedAt: lastResult.checkedAt,
  };
}
