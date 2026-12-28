import assert from "node:assert/strict";
import test from "node:test";

process.env.SUPABASE_URL = "";
process.env.SUPABASE_SECRET_KEY = "";

const userProfiles = await import("../dist/database/user-profile.repository.js");
const conversations = await import("../dist/database/conversation.repository.js");

test("two concurrent users retain separate names and Gemini interaction histories", async () => {
  const userA = `test-user-a-${crypto.randomUUID()}@s.whatsapp.net`;
  const userB = `test-user-b-${crypto.randomUUID()}@s.whatsapp.net`;

  await Promise.all([
    (async () => {
      await userProfiles.startUserOnboarding(userA);
      await userProfiles.completeUserOnboarding(userA, "Jaime");
      await conversations.saveConversationState(userA, {
        interaction_mode: "chat",
        pending_action: null,
      });
      await conversations.saveInteractionId(userA, "gemini-interaction-user-a");
    })(),
    (async () => {
      await userProfiles.startUserOnboarding(userB);
      await userProfiles.completeUserOnboarding(userB, "Marta");
      await conversations.saveConversationState(userB, {
        interaction_mode: "chat",
        pending_action: null,
      });
      await conversations.saveInteractionId(userB, "gemini-interaction-user-b");
    })(),
  ]);

  const [profileA, profileB, historyA, historyB] = await Promise.all([
    userProfiles.getUserProfile(userA),
    userProfiles.getUserProfile(userB),
    conversations.getPreviousInteractionId(userA),
    conversations.getPreviousInteractionId(userB),
  ]);

  assert.equal(profileA?.display_name, "Jaime");
  assert.equal(profileB?.display_name, "Marta");
  assert.equal(historyA, "gemini-interaction-user-a");
  assert.equal(historyB, "gemini-interaction-user-b");
});

test("group conversation histories stay separate by participant", async () => {
  const group = `120363-test-${crypto.randomUUID()}@g.us`;
  const participantA = `participant-a-${crypto.randomUUID()}@s.whatsapp.net`;
  const participantB = `participant-b-${crypto.randomUUID()}@s.whatsapp.net`;
  const groupKeyA = `${group}:${participantA}`;
  const groupKeyB = `${group}:${participantB}`;

  await Promise.all([
    conversations.saveInteractionId(groupKeyA, "gemini-group-user-a"),
    conversations.saveInteractionId(groupKeyB, "gemini-group-user-b"),
  ]);

  assert.equal(
    await conversations.getPreviousInteractionId(groupKeyA),
    "gemini-group-user-a",
  );
  assert.equal(
    await conversations.getPreviousInteractionId(groupKeyB),
    "gemini-group-user-b",
  );
});
