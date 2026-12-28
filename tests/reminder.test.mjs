import assert from "node:assert/strict";
import test from "node:test";
import { parseReminderRequest } from "../dist/services/reminder.service.js";

test("parses relative reminders and preserves the requested timezone", () => {
  const now = new Date("2026-12-26T10:00:00.000Z");
  const result = parseReminderRequest("Lembra-me daqui a 30 minutos de fazer uma chamada", "Africa/Maputo", now);
  assert.equal(result?.message, "fazer uma chamada");
  assert.equal(result?.remindAt.toISOString(), "2026-12-26T10:30:00.000Z");
  assert.equal(result?.timezone, "Africa/Maputo");
});

test("parses local tomorrow time and rejects impossible or past dates", () => {
  const now = new Date("2026-12-26T08:00:00.000Z");
  const result = parseReminderRequest("Lembra-me amanhã às 9h de estudar Java", "Africa/Maputo", now);
  assert.equal(result?.remindAt.toISOString(), "2026-12-27T07:00:00.000Z");
  assert.equal(parseReminderRequest("!lembrete 2026-02-30 09:00 | data errada", "Africa/Maputo", now), undefined);
  assert.equal(parseReminderRequest("Lembra-me hoje às 9h de estudar", "Africa/Maputo", now), undefined);
});
