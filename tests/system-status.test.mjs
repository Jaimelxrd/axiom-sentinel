import assert from "node:assert/strict";
import test from "node:test";

process.env.SUPABASE_URL = "";
process.env.SUPABASE_SECRET_KEY = "";
process.env.GEMINI_API_KEY = "";
const { getSystemStatus, setWhatsAppConnected } = await import("../dist/services/system.service.js");
const { recordGeminiResult } = await import("../dist/services/gemini-health.service.js");

test("status distinguishes unconfigured, untested and observed Gemini state", async () => {
  setWhatsAppConnected(true);
  const unconfigured = await getSystemStatus();
  assert.match(unconfigured, /WhatsApp: ligado/);
  assert.match(unconfigured, /Gemini: não configurado/);
  assert.match(unconfigured, /Dados: não configurado/);

  process.env.GEMINI_API_KEY = "test-placeholder";
  const untested = await getSystemStatus();
  assert.match(untested, /Gemini: configurado · ainda não testado/);

  recordGeminiResult(true);
  assert.match(await getSystemStatus(), /Gemini: última chamada bem-sucedida/);
  recordGeminiResult(false);
  assert.match(await getSystemStatus(), /Gemini: indisponível · última chamada falhou/);
});
