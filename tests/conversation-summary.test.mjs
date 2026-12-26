import assert from "node:assert/strict";
import test from "node:test";

process.env.SUPABASE_URL = "";
process.env.SUPABASE_SECRET_KEY = "";
process.env.GEMINI_API_KEY = "";
const { summarizeConversationWithAI } = await import("../dist/services/ai.service.js");

test("conversation summary is scoped to saved conversation context", async () => {
  const result = await summarizeConversationWithAI(`empty-${crypto.randomUUID()}`);
  assert.match(result, /Ainda não há conversa com IA guardada/);
});
