import assert from "node:assert/strict";
import test from "node:test";
import { isConfiguredOwner } from "../dist/services/capabilities.service.js";

test("owner authorization requires an exact canonical JID match", () => {
  const previous = process.env.BOT_OWNER_JID;
  try {
    process.env.BOT_OWNER_JID = "258800000000@s.whatsapp.net";
    assert.equal(isConfiguredOwner("258800000000@s.whatsapp.net"), true);
    assert.equal(isConfiguredOwner("258800000001@s.whatsapp.net"), false);
    assert.equal(isConfiguredOwner("258800000000@g.us"), false);
    process.env.BOT_OWNER_JID = "Jaime";
    assert.equal(isConfiguredOwner("Jaime"), false);
  } finally {
    if (previous === undefined) delete process.env.BOT_OWNER_JID;
    else process.env.BOT_OWNER_JID = previous;
  }
});
