import assert from "node:assert/strict";
import test from "node:test";

process.env.SUPABASE_URL = "";
process.env.SUPABASE_SECRET_KEY = "";
const { startReminderScheduler } = await import("../dist/services/reminder.service.js");

test("reminder scheduler stays non-fatal when Supabase tables are unavailable", async () => {
  startReminderScheduler({});
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.ok(true);
});
