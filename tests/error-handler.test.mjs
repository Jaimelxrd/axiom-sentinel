import assert from "node:assert/strict";
import test from "node:test";

test("external, database and unexpected failures become friendly public text and safe internal logs", async () => {
  const { safeErrorMessage, sanitizeUserFacingText } = await import("../dist/services/error-handler.service.js");
  const originalError = console.error;
  const logs = [];
  console.error = (...parts) => logs.push(parts.join(" "));
  const cases = [
    [new Error("503 gemini-3.5-flash-lite is currently experiencing high demand"), "Esta funcionalidade está temporariamente indisponível. Tenta novamente mais tarde."],
    [new Error("429 rate limit exceeded"), "Esta funcionalidade está temporariamente indisponível. Tenta novamente mais tarde."],
    [new Error("401 Unauthorized from https://internal.example/api"), "Ocorreu um problema ao processar o teu pedido. Tenta novamente."],
    [new Error("PGRST205 SQLSTATE 42501: permission denied for table bot_conversations"), "Ocorreu um problema ao processar o teu pedido. Tenta novamente."],
    [new Error("ECONNREFUSED 127.0.0.1:54322"), "N\u00e3o foi poss\u00edvel estabelecer a liga\u00e7\u00e3o necess\u00e1ria. Tenta novamente."],
    [new DOMException("The operation was aborted", "TimeoutError"), "Não foi possível processar o teu pedido neste momento. Tenta novamente dentro de instantes."],
    [new TypeError("stack trace\n    at privateFunction (C:\\server\\secret.ts:1:2)"), "Ocorreu um problema ao processar o teu pedido. Tenta novamente."],
    [{ response: "raw external response", stack: "internal stack" }, "Ocorreu um problema ao processar o teu pedido. Tenta novamente."],
  ];

  try {
    for (const [error, expected] of cases) {
      const publicText = safeErrorMessage(error, { context: "test-error" });
      assert.equal(publicText, expected);
      assert.equal(/\b(?:401|429|503|PGRST\d{3}|SQLSTATE|gemini-\d|stack trace|C:\\server)\b/i.test(publicText), false);
    }
    const secretError = new Error("SUPABASE_SERVICE_ROLE_KEY=sb_secret_abcdefghijklmnopqrstuv postgres://postgres:my-db-password@db.example.com/postgres https://service.example/?signature=private-signature-value");
    safeErrorMessage(secretError, { context: "secret-redaction" });
    const joinedLogs = logs.join("\n");
    assert.match(joinedLogs, /\[REDACTED\]/);
    assert.doesNotMatch(joinedLogs, /sb_secret_abcdefghijklmnopqrstuv|my-db-password|private-signature-value/);
    assert.equal(sanitizeUserFacingText("Model gemini-3.8-flash returned HTTP 503"), "Ocorreu um problema ao processar o teu pedido. Tenta novamente.");
    assert.equal(sanitizeUserFacingText("Could not find the table 'public.bot_conversations' in the schema cache"), "Ocorreu um problema ao processar o teu pedido. Tenta novamente.");
    assert.equal(sanitizeUserFacingText("PostgreSQL error: permission denied for table bot_tasks"), "Ocorreu um problema ao processar o teu pedido. Tenta novamente.");
    assert.match(sanitizeUserFacingText("Modelo configurado: gemini-3.8-flash", true), /gemini-3\.8-flash/);
    assert.doesNotMatch(sanitizeUserFacingText("diagnostic SUPABASE_SECRET_KEY=sb_secret_abcdefghijklmnopqrstuv", true), /sb_secret_abcdefghijklmnopqrstuv/);
  } finally {
    console.error = originalError;
  }
});

test("WhatsApp reply formatting sanitizes technical text by default", async () => {
  const { renderBotReply } = await import("../dist/commands/command.handler.js");
  assert.match(renderBotReply("503 gemini-3.8-flash internal error"), /Ocorreu um problema ao processar o teu pedido/);
  assert.match(renderBotReply("!admin status", true), /!admin status/);
});
