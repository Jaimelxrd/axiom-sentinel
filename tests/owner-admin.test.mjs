import assert from "node:assert/strict";
import test from "node:test";

process.env.SUPABASE_URL = "";
process.env.SUPABASE_SECRET_KEY = "";
delete process.env.GEMINI_API_KEY;

const { isOwnerCommand, runOwnerCommand } = await import("../dist/services/owner.service.js");
const { renderSubmenu } = await import("../dist/commands/command.handler.js");
const { getGeminiAvailability, recordGeminiResult } = await import("../dist/services/gemini-health.service.js");

test("owner command parser includes administrative subcommands", () => {
  assert.equal(isOwnerCommand("!admin status"), true);
  assert.equal(isOwnerCommand("!owner users"), true);
  assert.equal(isOwnerCommand("!administration"), false);
});

test("administrative access requires the exact configured OWNER_JID", async () => {
  const previous = process.env.OWNER_JID;
  process.env.OWNER_JID = "owner-test@s.whatsapp.net";
  try {
    await assert.rejects(
      runOwnerCommand("different-user@s.whatsapp.net", "!admin users"),
      /Sem autorização/,
    );
  } finally {
    if (previous === undefined) delete process.env.OWNER_JID;
    else process.env.OWNER_JID = previous;
  }
});

test("owner dashboard distinguishes unavailable storage from zero-valued metrics", async () => {
  const previousOwner = process.env.OWNER_JID;
  const previousKey = process.env.GEMINI_API_KEY;
  process.env.OWNER_JID = "owner-test@s.whatsapp.net";
  delete process.env.GEMINI_API_KEY;
  try {
    const panel = await runOwnerCommand("owner-test@s.whatsapp.net", "!admin");
    assert.match(panel, /Supabase: NÃO CONFIGURADO/);
    assert.match(panel, /Métricas persistidas: indisponíveis/);
    assert.doesNotMatch(panel, /Utilizadores: 0/);
  } finally {
    if (previousOwner === undefined) delete process.env.OWNER_JID;
    else process.env.OWNER_JID = previousOwner;
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  }
});

test("administrative changes ask for explicit confirmation and can be cancelled", async () => {
  const previous = process.env.OWNER_JID;
  process.env.OWNER_JID = "owner-confirm@s.whatsapp.net";
  try {
    const prompt = await runOwnerCommand("owner-confirm@s.whatsapp.net", "!admin feature calculator off");
    assert.match(prompt, /Confirma desactivar Calculadora/);
    assert.match(await runOwnerCommand("owner-confirm@s.whatsapp.net", "!admin cancel"), /cancelada/);
    assert.match(await runOwnerCommand("owner-confirm@s.whatsapp.net", "!admin confirm"), /Não há acção administrativa pendente/);
  } finally {
    if (previous === undefined) delete process.env.OWNER_JID;
    else process.env.OWNER_JID = previous;
  }
});

test("blocking a user is only queued and cannot execute without confirmation", async () => {
  const previous = process.env.OWNER_JID;
  process.env.OWNER_JID = "owner-block@s.whatsapp.net";
  try {
    const prompt = await runOwnerCommand(
      "owner-block@s.whatsapp.net",
      "!admin block target-user@s.whatsapp.net abuse",
    );
    assert.match(prompt, /Confirma o bloqueio/);
    assert.match(await runOwnerCommand("owner-block@s.whatsapp.net", "!admin cancel"), /cancelada/);
    assert.match(await runOwnerCommand("owner-block@s.whatsapp.net", "!admin confirm"), /Não há acção administrativa pendente/);
  } finally {
    if (previous === undefined) delete process.env.OWNER_JID;
    else process.env.OWNER_JID = previous;
  }
});

test("disabled features are labelled unavailable in the owner-facing menu", () => {
  const submenu = renderSubmenu("tools", {
    geminiConfigured: false,
    webSearchConfigured: false,
    transcription: false,
    sticker: true,
    videoDownload: false,
    productivityStorage: false,
    owner: false,
    featureEnabled: { calculator: false },
  });
  assert.match(submenu, /Calculadora · desactivada pelo proprietário/);
  assert.match(submenu, /Gestão de tarefas · indisponível neste ambiente/);
});

test("Gemini monitoring reports observed latency and real success/failure counts", () => {
  const previousKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "test-only-placeholder";
  try {
    const before = getGeminiAvailability();
    recordGeminiResult(true, 100);
    recordGeminiResult(false, 300, new Error("test request failed"));
    const after = getGeminiAvailability();
    assert.equal(after.calls, before.calls + 2);
    assert.equal(after.successes, before.successes + 1);
    assert.equal(after.failures, before.failures + 1);
    assert.equal(after.averageLatencyMs, ((before.averageLatencyMs ?? 0) * before.latencySamples + 400) / (before.latencySamples + 2));
    assert.match(after.lastError, /test request failed/);
  } finally {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  }
});
