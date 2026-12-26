import assert from "node:assert/strict";
import test from "node:test";

process.env.SUPABASE_URL = "";
process.env.SUPABASE_SECRET_KEY = "";
process.env.YTDLP_PATH = "__missing_ytdlp__";
process.env.FFMPEG_PATH = "__missing_ffmpeg__";

const { handleIncomingMessages } = await import("../dist/handlers/message.handler.js");
const { completeUserOnboarding } = await import("../dist/database/user-profile.repository.js");
const { getConversationState, saveConversationState } = await import("../dist/database/conversation.repository.js");

function makeSocket() {
  const sent = [];
  return {
    sent,
    async sendMessage(_jid, payload) {
      sent.push(payload);
      return { key: { id: `sent-${sent.length}` } };
    },
    async sendPresenceUpdate() {},
  };
}

function makeTextMessage(jid, id, text) {
  return {
    key: { remoteJid: jid, id, fromMe: false },
    message: { conversation: text },
  };
}

test("!menu tools works during AI chat and global help/exit retain state semantics", async () => {
  const jid = `navigation-${crypto.randomUUID()}@s.whatsapp.net`;
  await completeUserOnboarding(jid, "Marta");
  await saveConversationState(jid, { interaction_mode: "chat", pending_action: null });
  const socket = makeSocket();

  await handleIncomingMessages(socket, [makeTextMessage(jid, "menu-tools", "!menu tools")]);
  assert.match(socket.sent.at(-1).text, /FERRAMENTAS/);
  assert.match(socket.sent.at(-1).text, /Calculadora/);
  assert.equal((await getConversationState(jid)).interaction_mode, "chat");

  await handleIncomingMessages(socket, [makeTextMessage(jid, "typo-help", "!ajdua")]);
  assert.match(socket.sent.at(-1).text, /AXIOM SENTINEL/);
  assert.equal((await getConversationState(jid)).interaction_mode, "chat");

  await handleIncomingMessages(socket, [makeTextMessage(jid, "exit-chat", "!sair")]);
  assert.equal((await getConversationState(jid)).interaction_mode, "navigation");
});

test("menu commands work before onboarding and account opens the correct submenu", async () => {
  const jid = `new-user-${crypto.randomUUID()}@s.whatsapp.net`;
  const socket = makeSocket();
  await handleIncomingMessages(socket, [makeTextMessage(jid, "account-menu", "!menu account")]);
  assert.match(socket.sent.at(-1).text, /CONTA/);
  assert.match(socket.sent.at(-1).text, /!perfil/);
  assert.doesNotMatch(socket.sent.at(-1).text, /AI INTELLIGENCE|MEDIA LAB/);
});

test("!perfil only renders the profile associated with the sender JID", async () => {
  const jidA = `profile-a-${crypto.randomUUID()}@s.whatsapp.net`;
  const jidB = `profile-b-${crypto.randomUUID()}@s.whatsapp.net`;
  await completeUserOnboarding(jidA, "Marta");
  await completeUserOnboarding(jidB, "Kiko");
  const socket = makeSocket();

  await handleIncomingMessages(socket, [makeTextMessage(jidA, "profile-a", "!perfil")]);
  const replyA = socket.sent.at(-1).text;
  assert.match(replyA, /Marta/);
  assert.doesNotMatch(replyA, /Kiko/);

  await handleIncomingMessages(socket, [makeTextMessage(jidB, "profile-b", "!perfil")]);
  const replyB = socket.sent.at(-1).text;
  assert.match(replyB, /Kiko/);
  assert.doesNotMatch(replyB, /Marta/);
});

test("opening a category cancels stale media waits so the next request can run", async () => {
  const jid = `pending-${crypto.randomUUID()}@s.whatsapp.net`;
  await completeUserOnboarding(jid, "Marta");
  await saveConversationState(jid, { interaction_mode: "navigation", pending_action: "transcribe_audio" });
  const socket = makeSocket();

  await handleIncomingMessages(socket, [makeTextMessage(jid, "open-tools", "!menu tools")]);
  assert.equal((await getConversationState(jid)).pending_action, null);
  await handleIncomingMessages(socket, [makeTextMessage(jid, "calculate", "Quanto é 2 + 2?")]);
  assert.match(socket.sent.at(-1).text, /4/);
});
