import assert from "node:assert/strict";
import test from "node:test";
import { getSenderRole, isConfiguredOwner } from "../dist/services/capabilities.service.js";

test("owner authorization requires an exact canonical JID match", () => {
  const previous = process.env.OWNER_JID;
  try {
    process.env.OWNER_JID = "258800000000@s.whatsapp.net";
    assert.equal(isConfiguredOwner("258800000000@s.whatsapp.net"), true);
    assert.equal(getSenderRole("258800000000@s.whatsapp.net"), "OWNER");
    assert.equal(isConfiguredOwner("258800000001@s.whatsapp.net"), false);
    assert.equal(getSenderRole("258800000001@s.whatsapp.net"), "USER");
    assert.equal(isConfiguredOwner("258800000000@g.us"), false);
    process.env.OWNER_JID = "Jaime";
    assert.equal(isConfiguredOwner("Jaime"), false);
  } finally {
    if (previous === undefined) delete process.env.OWNER_JID;
    else process.env.OWNER_JID = previous;
  }
});
