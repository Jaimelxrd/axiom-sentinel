import assert from "node:assert/strict";
import test from "node:test";

const key = "productivity-flow-test@s.whatsapp.net";

test("task and reminder flows persist a private menu state and reject invalid menu choices", async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SECRET_KEY;
  const { beginProductivityFlow, continueProductivityFlow } = await import("../dist/services/productivity-flow.service.js");
  const { getConversationState } = await import("../dist/database/conversation.repository.js");
  const replies = [];
  const reply = async (text) => replies.push(text);

  await beginProductivityFlow(key, key, "tasks", reply);
  assert.match(replies.at(-1), /1 · Criar nova tarefa/);
  assert.equal((await getConversationState(key)).productivity_flow?.kind, "tasks");
  await continueProductivityFlow(key, key, "tasks", "9", reply);
  assert.match(replies.at(-1), /8 · Pesquisar tarefa/);
  assert.equal((await getConversationState(key)).productivity_flow?.step, "menu");
  await continueProductivityFlow(key, key, "tasks", "1", reply);
  assert.match(replies.at(-1), /Qual é o título/);
  assert.equal((await getConversationState(key)).productivity_flow?.step, "create_title");

  await beginProductivityFlow("reminder-flow-test@s.whatsapp.net", "reminder-flow-test@s.whatsapp.net", "reminders", reply);
  await continueProductivityFlow("reminder-flow-test@s.whatsapp.net", "reminder-flow-test@s.whatsapp.net", "reminders", "1", reply);
  assert.match(replies.at(-1), /Associar a uma tarefa/);
  assert.equal((await getConversationState("reminder-flow-test@s.whatsapp.net")).productivity_flow?.step, "create_kind");
});
