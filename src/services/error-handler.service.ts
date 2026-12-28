export interface SafeErrorOptions {
  context: string;
  fallback?: string;
}

export class UserFacingError extends Error {
  constructor(readonly userMessage: string, readonly code: string) {
    super(code);
    this.name = "UserFacingError";
  }
}

const DEFAULT_MESSAGE = "Ocorreu um problema ao processar o teu pedido. Tenta novamente.";
const TIMEOUT_MESSAGE = "Não foi possível processar o teu pedido neste momento. Tenta novamente dentro de instantes.";
const CONNECTION_MESSAGE = "Não foi possível estabelecer a ligação necessária. Tenta novamente.";
const SERVICE_MESSAGE = "Esta funcionalidade está temporariamente indisponível. Tenta novamente mais tarde.";

export function redactSensitiveText(input: string): string {
  return input
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/(["']?(?:GEMINI_API_KEY|SUPABASE_(?:SECRET_KEY|ACCESS_TOKEN|SERVICE_ROLE_KEY|ANON_KEY|URL)|DATABASE_URL|DB_PASSWORD|(?:API|ACCESS|CLIENT|PRIVATE|SECRET)[_\s-]?(?:KEY|TOKEN|SECRET)|AUTHORIZATION|PASSWORD)["']?\s*[:=]\s*["']?)[^\s,;"'}]+/gi, "$1[REDACTED]")
    .replace(/([?&](?:apikey|api_key|token|access_token|password|key|secret|signature|auth)=)[^&#\s]+/gi, "$1[REDACTED]")
    .replace(/((?:postgres(?:ql)?:\/\/)[^:\s/@]+:)[^@\s/]+(@)/gi, "$1[REDACTED]$2")
    .replace(/\bAIza[A-Za-z0-9_-]{20,}\b/g, "[REDACTED_API_KEY]")
    .replace(/\b(?:sk|sb_secret|sb_publishable)_[A-Za-z0-9_-]{16,}\b/gi, "[REDACTED_TOKEN]")
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|xox[baprs]-[A-Za-z0-9-]{20,})\b/g, "[REDACTED_TOKEN]")
    .replace(/\bAKIA[A-Z0-9]{16}\b/g, "[REDACTED_AWS_KEY]")
    .replace(/\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED_JWT]");
}

function detailsFor(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}\n${error.stack ?? ""}`;
  if (typeof error === "string") return error;
  try { return JSON.stringify(error); } catch { return String(error); }
}

export function logInternalError(context: string, error: unknown): void {
  try {
    const safeDetails = redactSensitiveText(detailsFor(error)).slice(0, 8_000);
    try { console.error(`[${context}] ${safeDetails}`); } catch { /* Keep error reporting non-throwing. */ }
    void import("../database/productivity.repository.js")
      .then(({ writeAdminEvent }) => writeAdminEvent("runtime_error", `${context}: ${safeDetails}`, "error"))
      .catch((loggingError) => {
        const loggingDetails = redactSensitiveText(detailsFor(loggingError)).slice(0, 1_000);
        try { console.error(`[${context}:admin-log] ${loggingDetails}`); } catch { /* Ignore a secondary logger failure. */ }
      });
  } catch {
    try { console.error(`[${context}] Internal error could not be formatted safely.`); } catch { /* Ignore a secondary logger failure. */ }
  }
}

function classify(details: string): string | undefined {
  if (/\b(?:timeout|timed out|etimedout|aborterror|timeouterror)\b/i.test(details)) return TIMEOUT_MESSAGE;
  if (/\b(?:econnreset|econnrefused|enotfound|eai_again|fetch failed|network error|socket hang up)\b/i.test(details)) return CONNECTION_MESSAGE;
  if (/\b(?:429|503|502|500|quota|rate.?limit|resource.?exhausted|service unavailable)\b/i.test(details)) return SERVICE_MESSAGE;
  return undefined;
}

export function safeErrorMessage(error: unknown, options: SafeErrorOptions): string {
  logInternalError(options.context, error);
  if (error instanceof UserFacingError) return redactSensitiveText(error.userMessage);
  try { return classify(detailsFor(error)) ?? options.fallback ?? DEFAULT_MESSAGE; }
  catch { return options.fallback ?? DEFAULT_MESSAGE; }
}

const INTERNAL_CONTENT = /(?:\b(?:HTTP\s*)?(?:400|401|403|404|408|409|429|500|502|503|504)\b|\bPGRST\d{3}\b|\bSQLSTATE\b|\b(?:ECONN(?:RESET|REFUSED)|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|UND_ERR_[A-Z_]+)\b|\bpostgres(?:ql)?:\/\/|\b(?:stack trace|traceback)\b|^\s*at\s+.+\([^\n]+:\d+:\d+\)|\b(?:TypeError|ReferenceError|SyntaxError|PostgrestError|TimeoutError|AbortError|Error):|\b(?:gemini|gpt)-\d+(?:\.\d+)?-[a-z0-9-]+\b|generativelanguage\.googleapis\.com|\.supabase\.co\b|\b(?:database|SQL|PostgreSQL)\s+(?:error|exception|failure)\b|\bpermission denied for table\b|\bcould not find the table\b|\bschema cache\b)/im;

export function sanitizeUserFacingText(text: string, ownerAuthenticated = false): string {
  const redacted = redactSensitiveText(text);
  if (ownerAuthenticated) return redacted;
  return INTERNAL_CONTENT.test(redacted) ? DEFAULT_MESSAGE : redacted;
}

export async function replyWithSafeError(
  reply: (text: string) => Promise<void>,
  error: unknown,
  options: SafeErrorOptions,
): Promise<void> {
  const message = safeErrorMessage(error, options);
  try {
    await reply(message);
  } catch (sendError) {
    logInternalError(`${options.context}:reply`, sendError);
  }
}
