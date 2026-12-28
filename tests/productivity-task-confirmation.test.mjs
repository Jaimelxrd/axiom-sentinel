import assert from "node:assert/strict";
import test from "node:test";

test("task wizard requests all fields and inserts only after explicit confirmation", async () => {
  process.env.SUPABASE_URL = "https://productivity-flow-test.supabase.co";
  process.env.SUPABASE_SECRET_KEY = "test-service-key";
  const tables = new Map();
  const inserts = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const table = url.pathname.split("/").at(-1);
    const method = init.method ?? "GET";
    if (table === "bot_conversations" && method === "GET") {
      const chat = (url.searchParams.get("chat_id") ?? "").replace(/^eq\./, "");
      const row = tables.get(`conversation:${chat}`);
      return row ? new Response(JSON.stringify(row), { status: 200, headers: { "content-type": "application/json" } }) : new Response(null, { status: 204 });
    }
    if (table === "bot_conversations" && method === "POST") {
      const parsed = JSON.parse(String(init.body));
      const row = Array.isArray(parsed) ? parsed[0] : parsed;
      tables.set(`conversation:${row.chat_id}`, row);
      return new Response(null, { status: 204 });
    }
    if (table === "bot_tasks" && method === "POST") {
      const row = JSON.parse(String(init.body));
      inserts.push(row);
      return new Response(JSON.stringify({ id: "task-1", ...row, status: "pending", created_at: new Date().toISOString(), updated_at: new Date().toISOString(), completed_at: null }), { status: 201, headers: { "content-type": "application/json" } });
    }
    if (table === "bot_reminders" && method === "POST") {
      const row = JSON.parse(String(init.body));
      inserts.push(row);
      return new Response(JSON.stringify({ id: "reminder-1", ...row, status: "pending", created_at: new Date().toISOString(), sent_at: null, attempt_count: 0, next_attempt_at: null, last_error: null }), { status: 201, headers: { "content-type": "application/json" } });
    }
    if (table === "bot_usage_events" && method === "POST") return new Response("[]", { status: 201, headers: { "content-type": "application/json" } });
    throw new Error(`Unexpected mocked request: ${method} ${url.pathname}`);
  };

  const { beginProductivityFlow, continueProductivityFlow } = await import(`../dist/services/productivity-flow.service.js?confirm=${crypto.randomUUID()}`);
  const key = "task-wizard-owner@s.whatsapp.net";
  const reply = async () => {};
  await beginProductivityFlow(key, key, "tasks", reply);
  await continueProductivityFlow(key, key, "tasks", "1", reply);
  await continueProductivityFlow(key, key, "tasks", "Estudar Java", reply);
  await continueProductivityFlow(key, key, "tasks", "4", reply);
  await continueProductivityFlow(key, key, "tasks", "Criar uma API", reply);
  await continueProductivityFlow(key, key, "tasks", "sem prazo", reply);
  assert.equal(inserts.length, 0);

  await continueProductivityFlow(key, key, "tasks", "sim", reply);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].title, "Estudar Java");
  assert.equal(inserts[0].priority, "urgent");
  assert.equal(inserts[0].description, "Criar uma API");
  assert.equal(inserts[0].due_at, null);

  inserts.length = 0;
  const reminderKey = "reminder-wizard-user@s.whatsapp.net";
  await beginProductivityFlow(reminderKey, reminderKey, "reminders", reply);
  await continueProductivityFlow(reminderKey, reminderKey, "reminders", "1", reply);
  await continueProductivityFlow(reminderKey, reminderKey, "reminders", "2", reply);
  await continueProductivityFlow(reminderKey, reminderKey, "reminders", "Chamada", reply);
  await continueProductivityFlow(reminderKey, reminderKey, "reminders", "Falar com a equipa", reply);
  const tomorrow = new Date(Date.now() + 36 * 60 * 60 * 1000);
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Maputo", year: "numeric", month: "2-digit", day: "2-digit" }).format(tomorrow);
  await continueProductivityFlow(reminderKey, reminderKey, "reminders", date, reply);
  await continueProductivityFlow(reminderKey, reminderKey, "reminders", "23:50", reply);
  assert.equal(inserts.length, 0);
  await continueProductivityFlow(reminderKey, reminderKey, "reminders", "sim", reply);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].title, "Chamada");
  assert.equal(inserts[0].message, "Falar com a equipa");
  assert.equal(inserts[0].reminder_kind, "free");
  assert.equal(inserts[0].timezone, "Africa/Maputo");
});
