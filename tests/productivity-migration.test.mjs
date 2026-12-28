import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("productivity migration preserves old rows and adds associations, rules and atomic delivery claims", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261228140000_reorganize_productivity_flows.sql", import.meta.url), "utf8");
  assert.match(sql, /update public\.bot_tasks set title = left\(trim\(description\), 120\)/i);
  assert.match(sql, /update public\.bot_reminders set title = left\(trim\(message\), 120\)/i);
  assert.match(sql, /task_id uuid references public\.bot_tasks\(id\)/i);
  assert.match(sql, /schedule_kind in \('custom', 'task_due_3_days', 'task_due_1_day', 'task_due_day'\)/i);
  assert.match(sql, /for update skip locked/i);
  assert.match(sql, /status in \('pending', 'failed', 'sending'\) and remind_at > now\(\)/i);
  assert.match(sql, /r\.schedule_kind <> 'custom'/i);
  assert.doesNotMatch(sql, /\bdrop\s+table\b|\bdelete\s+from\s+public\.(?:bot_tasks|bot_reminders)\b/i);
});
