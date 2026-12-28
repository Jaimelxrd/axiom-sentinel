import assert from "node:assert/strict";
import test from "node:test";

const taskId = "550e8400-e29b-41d4-a716-446655440000";
const reminderId = "550e8400-e29b-41d4-a716-446655440001";

test("task edit commands parse IDs and replacement descriptions", async () => {
  process.env.SUPABASE_URL = "https://productivity-test.supabase.co";
  process.env.SUPABASE_SECRET_KEY = "test-service-key";
  const { parseTaskRequest } = await import("../dist/services/task.service.js");

  assert.deepEqual(parseTaskRequest(`!editar-tarefa ${taskId} | estudar TypeScript`), {
    action: "edit",
    id: taskId,
    description: "estudar TypeScript",
  });
  assert.deepEqual(parseTaskRequest(`Muda a tarefa ${taskId} para rever o projecto`), {
    action: "edit",
    id: taskId,
    description: "rever o projecto",
  });
  assert.equal(parseTaskRequest("!editar-tarefa inválido | testar"), undefined);
});

test("reminder edits parse the new schedule and preserve Maputo timezone", async () => {
  const { parseReminderEditRequest } = await import("../dist/services/reminder.service.js");
  const now = new Date("2026-12-28T08:00:00.000Z");
  const parsed = parseReminderEditRequest(
    `!editar-lembrete ${reminderId} | amanhã às 9h de rever o projecto`,
    "Africa/Maputo",
    now,
  );

  assert.equal(parsed?.id, reminderId);
  assert.equal(parsed?.message, "rever o projecto");
  assert.equal(parsed?.remindAt.toISOString(), "2026-12-29T07:00:00.000Z");
  assert.equal(parsed?.timezone, "Africa/Maputo");
  assert.equal(parseReminderEditRequest(`!editar-lembrete ${reminderId} | hoje às 7h de passado`, "Africa/Maputo", now), undefined);
});

test("task and reminder updates stay scoped to the owner and pending rows", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    const task = url.pathname.endsWith("/bot_tasks");
    const row = task
      ? { id: taskId, user_jid: "user-a@s.whatsapp.net", description: "nova tarefa", status: "pending", created_at: "2026-12-28T10:00:00Z", updated_at: "2026-12-28T10:01:00Z", completed_at: null }
      : { id: reminderId, user_jid: "user-a@s.whatsapp.net", message: "novo lembrete", remind_at: "2026-12-29T07:00:00Z", timezone: "Africa/Maputo", status: "pending", created_at: "2026-12-28T10:00:00Z", sent_at: null };
    return new Response(JSON.stringify(row), { status: 200, headers: { "content-type": "application/json" } });
  };

  try {
    const repository = await import("../dist/database/productivity.repository.js");
    const task = await repository.updateTaskDescription("user-a@s.whatsapp.net", taskId, " nova tarefa ");
    const remindAt = new Date("2026-12-29T07:00:00Z");
    const reminder = await repository.updateReminder("user-a@s.whatsapp.net", reminderId, "novo lembrete", remindAt, "Africa/Maputo");

    assert.equal(task?.description, "nova tarefa");
    assert.equal(reminder?.message, "novo lembrete");
    assert.equal(calls.length, 2);
    for (const call of calls) {
      assert.equal(call.init.method, "PATCH");
      assert.equal(call.url.searchParams.get("user_jid"), "eq.user-a@s.whatsapp.net");
      assert.equal(call.url.searchParams.get("status"), "eq.pending");
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
