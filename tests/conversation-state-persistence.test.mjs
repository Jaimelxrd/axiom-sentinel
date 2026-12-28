import assert from "node:assert/strict";
import test from "node:test";

test("current submenu and feature state survive a repository reload without crossing JIDs", async () => {
  const originalUrl = process.env.SUPABASE_URL;
  const originalKey = process.env.SUPABASE_SECRET_KEY;
  const originalFetch = globalThis.fetch;
  const rows = new Map();
  process.env.SUPABASE_URL = "https://state-test.supabase.co";
  process.env.SUPABASE_SECRET_KEY = "test-service-key";
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? "GET";
    if (method === "POST" && url.pathname.endsWith("/bot_conversations")) {
      const row = JSON.parse(String(init.body));
      rows.set(row.chat_id, row);
      return new Response(null, { status: 204 });
    }
    if (method === "GET" && url.pathname.endsWith("/bot_conversations")) {
      const filter = url.searchParams.get("chat_id") ?? "";
      const row = rows.get(filter.replace(/^eq\./, ""));
      return row
        ? new Response(JSON.stringify(row), { status: 200, headers: { "content-type": "application/json" } })
        : new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected mocked Supabase request: ${method} ${url.pathname}`);
  };

  try {
    const firstRepository = await import(`../dist/database/conversation.repository.js?initial=${crypto.randomUUID()}`);
    await firstRepository.saveConversationState("user-a@s.whatsapp.net", {
      interaction_mode: "navigation",
      current_menu: "tools",
      pending_action: null,
      productivity_flow: { kind: "tasks", step: "create_title", draft: { title: "Roteiro" } },
    });
    await firstRepository.saveConversationState("user-b@s.whatsapp.net", {
      interaction_mode: "feature",
      current_menu: null,
      pending_action: "calculator",
    });

    const reloadedRepository = await import(`../dist/database/conversation.repository.js?reload=${crypto.randomUUID()}`);
    assert.deepEqual(await reloadedRepository.getConversationState("user-a@s.whatsapp.net"), {
      interaction_mode: "navigation",
      current_menu: "tools",
      pending_action: null,
      gemini_interaction_id: null,
      productivity_flow: { kind: "tasks", step: "create_title", draft: { title: "Roteiro" } },
    });
    assert.deepEqual(await reloadedRepository.getConversationState("user-b@s.whatsapp.net"), {
      interaction_mode: "feature",
      current_menu: null,
      pending_action: "calculator",
      gemini_interaction_id: null,
      productivity_flow: null,
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = originalKey;
  }
});
