import assert from "node:assert/strict";
import test from "node:test";

test("reminder delivery records sent and failed attempts through atomic Supabase RPCs", async () => {
  process.env.SUPABASE_URL = "https://delivery-test.supabase.co";
  process.env.SUPABASE_SECRET_KEY = "test-service-key";
  const rpcCalls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const rpc = url.pathname.split("/").at(-1);
    const body = JSON.parse(String(init.body ?? "{}"));
    rpcCalls.push({ rpc, body });
    if (rpc === "claim_due_bot_reminders") {
      const id = rpcCalls.filter((call) => call.rpc === rpc).length === 1 ? "reminder-success" : "reminder-failure";
      const row = { id, user_jid: "delivery-user@s.whatsapp.net", title: "Aviso", message: "Falar com a equipa", task_id: null, reminder_kind: "free", schedule_kind: "custom", remind_at: "2026-12-29T07:00:00Z", timezone: "Africa/Maputo", status: "sending", created_at: "2026-12-28T10:00:00Z", sent_at: null, attempt_count: 1, next_attempt_at: null, last_error: null };
      return new Response(JSON.stringify([row]), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response("true", { status: 200, headers: { "content-type": "application/json" } });
  };

  const { dispatchDueReminders } = await import(`../dist/services/reminder.service.js?delivery=${crypto.randomUUID()}`);
  const successSocket = { sendMessage: async () => ({ key: { id: "wa-message-1" } }) };
  assert.equal(await dispatchDueReminders(successSocket), 1);
  const failureSocket = { sendMessage: async () => { throw new Error("temporary WhatsApp failure"); } };
  assert.equal(await dispatchDueReminders(failureSocket), 0);

  assert.equal(rpcCalls.filter((call) => call.rpc === "claim_due_bot_reminders").length, 2);
  assert.equal(rpcCalls.some((call) => call.rpc === "finish_bot_reminder_delivery" && call.body.p_whatsapp_message_id === "wa-message-1"), true);
  assert.equal(rpcCalls.some((call) => call.rpc === "fail_bot_reminder_delivery" && call.body.p_error === "temporary WhatsApp failure"), true);
});
