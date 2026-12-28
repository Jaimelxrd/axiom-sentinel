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

test("submenu navigation persists and global help/exit remain available", async () => {
  const jid = `navigation-${crypto.randomUUID()}@s.whatsapp.net`;
  await completeUserOnboarding(jid, "Marta");
  await saveConversationState(jid, { interaction_mode: "chat", pending_action: null });
  const socket = makeSocket();

  await handleIncomingMessages(socket, [makeTextMessage(jid, "menu-tools", "!menu tools")]);
  assert.match(socket.sent.at(-1).text, /FERRAMENTAS/);
  assert.match(socket.sent.at(-1).text, /Calculadora/);
  assert.equal((await getConversationState(jid)).interaction_mode, "navigation");
  assert.equal((await getConversationState(jid)).current_menu, "tools");
  assert.equal((await getConversationState(jid)).pending_action, null);

  await handleIncomingMessages(socket, [makeTextMessage(jid, "typo-help", "!ajdua")]);
  assert.match(socket.sent.at(-1).text, /AXIOM SENTINEL/);
  assert.equal((await getConversationState(jid)).interaction_mode, "navigation");

  await handleIncomingMessages(socket, [makeTextMessage(jid, "exit-chat", "!sair")]);
  assert.equal((await getConversationState(jid)).interaction_mode, "navigation");
});

test("menu commands work before onboarding and account opens the correct submenu", async () => {
  const jid = `new-user-${crypto.randomUUID()}@s.whatsapp.net`;
  const socket = makeSocket();
  await handleIncomingMessages(socket, [makeTextMessage(jid, "account-menu", "!menu account")]);
  assert.match(socket.sent.at(-1).text, /CONTA/);
  assert.match(socket.sent.at(-1).text, /Perfil do utilizador/);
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
  assert.equal((await getConversationState(jid)).interaction_mode, "navigation");
  assert.equal((await getConversationState(jid)).current_menu, "tools");
  await handleIncomingMessages(socket, [makeTextMessage(jid, "select-calculator", "1")]);
  assert.equal((await getConversationState(jid)).interaction_mode, "feature");
  assert.equal((await getConversationState(jid)).pending_action, "calculator");
  await handleIncomingMessages(socket, [makeTextMessage(jid, "calculate", "Quanto é 2 + 2?")]);
  assert.match(socket.sent.at(-1).text, /4/);
});

test("navigation shows the menu without semantically answering a regular message", async () => {
  const jid = `nav-block-${crypto.randomUUID()}@s.whatsapp.net`;
  await completeUserOnboarding(jid, "Marta");
  await saveConversationState(jid, { interaction_mode: "navigation", pending_action: null, clearGeminiHistory: true });
  const socket = makeSocket();

  await handleIncomingMessages(socket, [makeTextMessage(jid, "general-question", "Qual é a capital de França?")]);
  assert.equal((await getConversationState(jid)).interaction_mode, "navigation");
  assert.match(socket.sent[0].text, /AXIOM SENTINEL/);
  assert.doesNotMatch(socket.sent[0].text, /Paris/);
});

test("explicit conversation selection enters AI_CHAT and !menu resets to navigation", async () => {
  const jid = `nav-chat-${crypto.randomUUID()}@s.whatsapp.net`;
  await completeUserOnboarding(jid, "Marta");
  const socket = makeSocket();

  await handleIncomingMessages(socket, [makeTextMessage(jid, "start-chat", "!conversar")]);
  assert.equal((await getConversationState(jid)).interaction_mode, "chat");
  await handleIncomingMessages(socket, [makeTextMessage(jid, "back-menu", "!menu")]);
  assert.equal((await getConversationState(jid)).interaction_mode, "navigation");
  assert.equal((await getConversationState(jid)).pending_action, null);
});

test("AI_CHAT exits safely when Gemini is not configured", async () => {
  const jid = `chat-route-${crypto.randomUUID()}@s.whatsapp.net`;
  const originalKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  await completeUserOnboarding(jid, "Marta");
  await saveConversationState(jid, { interaction_mode: "chat", current_menu: null, pending_action: null });
  const socket = makeSocket();
  try {
    await handleIncomingMessages(socket, [makeTextMessage(jid, "free-chat", "Explica a gravidade em termos simples.")]);
    assert.match(socket.sent.at(-1).text, /IA está indisponível/);
    assert.doesNotMatch(socket.sent.at(-1).text, /Escolhe primeiro uma funcionalidade/);
    assert.equal((await getConversationState(jid)).interaction_mode, "navigation");
  } finally {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  }
});

test("unauthorized owner command does not reveal owner configuration", async () => {
  const jid = `ordinary-user-${crypto.randomUUID()}@s.whatsapp.net`;
  const original = process.env.OWNER_JID;
  delete process.env.OWNER_JID;
  await completeUserOnboarding(jid, "Marta");
  const socket = makeSocket();
  try {
    await handleIncomingMessages(socket, [makeTextMessage(jid, "owner-denied", "!owner")]);
    assert.match(socket.sent.at(-1).text, /Sem autorização/);
    assert.doesNotMatch(socket.sent.at(-1).text, /OWNER_JID|JID do proprietário|2588/);
  } finally {
    if (original === undefined) delete process.env.OWNER_JID;
    else process.env.OWNER_JID = original;
  }
});

test("only the configured OWNER_JID receives the Senhor treatment", async () => {
  const jid = `owner-${crypto.randomUUID()}@s.whatsapp.net`;
  const original = process.env.OWNER_JID;
  process.env.OWNER_JID = jid;
  await completeUserOnboarding(jid, "Jaime");
  const socket = makeSocket();
  try {
    await handleIncomingMessages(socket, [makeTextMessage(jid, "owner-help", "!ajuda")]);
    assert.match(socket.sent.at(-1).text, /Senhor/);
  } finally {
    if (original === undefined) delete process.env.OWNER_JID;
    else process.env.OWNER_JID = original;
  }
});

test("calculator rejects unrelated text without switching state or using Gemini", async () => {
  const jid = `calculator-scope-${crypto.randomUUID()}@s.whatsapp.net`;
  await completeUserOnboarding(jid, "Marta");
  const socket = makeSocket();
  await handleIncomingMessages(socket, [makeTextMessage(jid, "select-tools", "!menu tools")]);
  await handleIncomingMessages(socket, [makeTextMessage(jid, "select-calculator", "1")]);

  await handleIncomingMessages(socket, [makeTextMessage(jid, "bad-input-1", "sdf")]);
  assert.match(socket.sent.at(-1).text, /expressão matemática/);
  assert.equal((await getConversationState(jid)).pending_action, "calculator");

  await handleIncomingMessages(socket, [makeTextMessage(jid, "bad-input-2", "porque a Terra é plana?")]);
  assert.match(socket.sent.at(-1).text, /expressão matemática/);
  assert.equal((await getConversationState(jid)).pending_action, "calculator");

  await handleIncomingMessages(socket, [makeTextMessage(jid, "valid-input", "3 + 4")]);
  assert.match(socket.sent.at(-1).text, /7/);
  assert.equal((await getConversationState(jid)).pending_action, "calculator");

  await handleIncomingMessages(socket, [makeTextMessage(jid, "leave-calculator", "!sair")]);
  assert.equal((await getConversationState(jid)).interaction_mode, "navigation");
  assert.equal((await getConversationState(jid)).pending_action, null);
});

test("download feature is blocked when yt-dlp and FFmpeg are unavailable", async () => {
  const jid = `video-scope-${crypto.randomUUID()}@s.whatsapp.net`;
  await completeUserOnboarding(jid, "Marta");
  const socket = makeSocket();
  await saveConversationState(jid, { interaction_mode: "feature", current_menu: null, pending_action: "download_video" });
  await handleIncomingMessages(socket, [makeTextMessage(jid, "bad-video-input", "Como está o tempo?")]);
  assert.match(socket.sent.at(-1).text, /funcionalidade está indisponível/);
  assert.equal((await getConversationState(jid)).interaction_mode, "navigation");
  assert.equal((await getConversationState(jid)).pending_action, null);
});

test("top-level and submenu numbers only select while in NAVIGATION", async () => {
  const jid = `number-context-${crypto.randomUUID()}@s.whatsapp.net`;
  await completeUserOnboarding(jid, "Marta");
  const socket = makeSocket();

  await handleIncomingMessages(socket, [makeTextMessage(jid, "main-tools", "3")]);
  assert.equal((await getConversationState(jid)).current_menu, "tools");
  await handleIncomingMessages(socket, [makeTextMessage(jid, "tools-one", "1")]);
  assert.equal((await getConversationState(jid)).pending_action, "calculator");

  await handleIncomingMessages(socket, [makeTextMessage(jid, "calculator-four", "4")]);
  assert.match(socket.sent.at(-1).text, /expressão matemática/);
  assert.equal((await getConversationState(jid)).pending_action, "calculator");
});

test("two users can select different features without sharing state", async () => {
  const jidA = `state-a-${crypto.randomUUID()}@s.whatsapp.net`;
  const jidB = `state-b-${crypto.randomUUID()}@s.whatsapp.net`;
  await completeUserOnboarding(jidA, "Marta");
  await completeUserOnboarding(jidB, "Kiko");
  const socket = makeSocket();

  await Promise.all([
    handleIncomingMessages(socket, [makeTextMessage(jidA, "a-tools", "!menu tools")]),
    handleIncomingMessages(socket, [makeTextMessage(jidB, "b-ai", "!menu ai")]),
  ]);
  await Promise.all([
    handleIncomingMessages(socket, [makeTextMessage(jidA, "a-calculator", "1")]),
    handleIncomingMessages(socket, [makeTextMessage(jidB, "b-chat", "1")]),
  ]);

  assert.equal((await getConversationState(jidA)).interaction_mode, "feature");
  assert.equal((await getConversationState(jidA)).pending_action, "calculator");
  assert.equal((await getConversationState(jidB)).interaction_mode, "chat");
  assert.equal((await getConversationState(jidB)).pending_action, null);
});

test("media must be selected before an audio message is processed", async () => {
  const jid = `audio-selection-${crypto.randomUUID()}@s.whatsapp.net`;
  await completeUserOnboarding(jid, "Marta");
  const socket = makeSocket();
  const message = makeTextMessage(jid, "voice-before-selection", "");
  message.message = { audioMessage: { mimetype: "audio/ogg; codecs=opus" } };

  await handleIncomingMessages(socket, [message]);
  assert.equal((await getConversationState(jid)).interaction_mode, "navigation");
  assert.match(socket.sent[0].text, /AXIOM SENTINEL/);
});
