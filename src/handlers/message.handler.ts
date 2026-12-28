import {
  downloadMediaMessage,
  getInteractiveResponse,
  normalizeMessageContent,
  type WASocket,
  type WAMessage,
} from "@whiskeysockets/baileys";
import {
  buildMainMenuMessage,
  renderBotReply,
  renderHelp,
  renderMainMenu,
} from "../commands/command.handler.js";
import {
  getConversationState,
  saveConversationState,
} from "../database/conversation.repository.js";
import {
  completeUserOnboarding,
  getUserProfile,
  startUserOnboarding,
  type UserProfile,
} from "../database/user-profile.repository.js";
import {
  getSupportedAudioMimeType,
  MAX_TRANSCRIPTION_AUDIO_BYTES,
  chatWithAI,
  routeUserText,
  transcribeAudio,
  type UserTextDecision,
} from "../services/ai.service.js";
import { getIdentityQuestionReply } from "../services/identity.service.js";

const MAX_REMEMBERED_MESSAGES = 5_000;
const GROUP_JID_SUFFIX = "@g.us";
const processedMessageIds = new Set<string>();
const userMessageQueues = new Map<string, Promise<void>>();
const INTRODUCTION_MESSAGE = [
  "╭━━━━━━━━━━━━━━━━━━━━━━╮",
  "      ◈ AXIOM SENTINEL ◈",
  "╰━━━━━━━━━━━━━━━━━━━━━━╯",
  "",
  "✦ Sistema inicializado com sucesso.",
  "",
  "Olá! Sou o AXIOM SENTINEL, o teu assistente digital.",
  "Posso responder às tuas perguntas, conversar contigo e ajudar a processar conteúdos.",
  "",
  "◆ Como gostarias que eu te chamasse?",
].join("\n");

class AudioSizeLimitError extends Error {}

function getTextContent(message: WAMessage): string | undefined {
  const content = normalizeMessageContent(message.message);
  const text = content?.conversation ?? content?.extendedTextMessage?.text;
  return text?.trim() || undefined;
}

function getMenuSelection(message: WAMessage):
  | "chat"
  | "transcribe_audio"
  | "download_video"
  | "process_media"
  | "help"
  | "games"
  | undefined {
  const response = getInteractiveResponse(message);
  if (response?.type !== "list" && response?.type !== "native_flow") {
    return undefined;
  }

  const menuSelections: Record<
    string,
    | "chat"
    | "transcribe_audio"
    | "download_video"
    | "process_media"
    | "help"
    | "games"
  > = {
    menu_chat: "chat",
    menu_transcribe_audio: "transcribe_audio",
    menu_download_video: "download_video",
    menu_process_media: "process_media",
    menu_help: "help",
    menu_games: "games",
  };
  return response.id ? menuSelections[response.id] : undefined;
}

function getNumberedMenuSelection(text: string | undefined):
  | "chat"
  | "transcribe_audio"
  | "download_video"
  | "process_media"
  | "help"
  | "games"
  | undefined {
  const numberedSelections: Record<
    string,
    | "chat"
    | "transcribe_audio"
    | "download_video"
    | "process_media"
    | "help"
    | "games"
  > = {
    "1": "chat",
    "2": "transcribe_audio",
    "3": "download_video",
    "4": "process_media",
    "5": "games",
    "6": "help",
  };
  return text ? numberedSelections[text.trim()] : undefined;
}

function rememberMessage(messageId: string): void {
  processedMessageIds.add(messageId);
  if (processedMessageIds.size <= MAX_REMEMBERED_MESSAGES) return;

  const oldestMessageId = processedMessageIds.values().next().value;
  if (oldestMessageId) processedMessageIds.delete(oldestMessageId);
}

function isGroupChat(chatId: string): boolean {
  return chatId.endsWith(GROUP_JID_SUFFIX);
}

function getUserJid(message: WAMessage, chatId: string, isGroup: boolean):
  | string
  | undefined {
  const primaryJid = isGroup ? message.key.participant : chatId;
  const alternateJid = isGroup
    ? message.key.participantAlt
    : message.key.remoteJidAlt;
  const candidates = [primaryJid, alternateJid].filter(
    (jid): jid is string => Boolean(jid),
  );

  return (
    candidates.find((jid) => jid.endsWith("@s.whatsapp.net")) ?? candidates[0]
  );
}

function getConversationKey(chatId: string, userJid: string): string {
  return isGroupChat(chatId) ? `${chatId}:${userJid}` : userJid;
}

async function sendReply(
  socket: WASocket,
  chatId: string,
  isGroup: boolean,
  message: WAMessage,
  text: string,
): Promise<void> {
  const formattedText = renderBotReply(text);
  if (isGroup) {
    await socket.sendMessage(chatId, { text: formattedText }, { quoted: message });
    return;
  }
  await socket.sendMessage(chatId, { text: formattedText });
}

async function sendMainMenu(
  socket: WASocket,
  chatId: string,
  isGroup: boolean,
  message: WAMessage | undefined,
  displayName: string,
): Promise<void> {
  const menuMessage = buildMainMenuMessage(displayName);
  const textMenu = renderMainMenu(displayName);
  let sentText: WAMessage | undefined;
  if (isGroup && message) {
    sentText = await socket.sendMessage(
      chatId,
      { text: textMenu },
      { quoted: message },
    );
  } else {
    sentText = await socket.sendMessage(chatId, { text: textMenu });
  }
  console.info(
    `Text menu sent; WhatsApp message ID: ${sentText?.key.id ?? "unknown"}.`,
  );

  try {
    let sentButtons: WAMessage | undefined;
    if (isGroup && message) {
      sentButtons = await socket.sendMessage(chatId, menuMessage, {
        quoted: message,
      });
    } else {
      sentButtons = await socket.sendMessage(chatId, menuMessage);
    }
    console.info(
      `Menu buttons sent; WhatsApp message ID: ${sentButtons?.key.id ?? "unknown"}.`,
    );
  } catch (error) {
    console.warn(
      "Could not send the menu buttons; the text menu was already sent.",
      error instanceof Error ? error.message : "Unknown error.",
    );
  }
}

async function downloadAudioWithinLimit(
  socket: WASocket,
  message: WAMessage,
): Promise<Buffer> {
  const stream = await downloadMediaMessage(
    message,
    "stream",
    {},
    { logger: socket.logger, reuploadRequest: socket.updateMediaMessage },
  );
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.length;
    if (totalBytes > MAX_TRANSCRIPTION_AUDIO_BYTES) {
      stream.destroy();
      throw new AudioSizeLimitError("Audio file exceeds the supported size limit.");
    }
    chunks.push(buffer);
  }

  return Buffer.concat(chunks, totalBytes);
}

async function transcribeIncomingAudio(
  socket: WASocket,
  message: WAMessage,
): Promise<string> {
  const audio = normalizeMessageContent(message.message)?.audioMessage;
  const mimeType = getSupportedAudioMimeType(audio?.mimetype);
  if (!audio || !mimeType) {
    return "Esse formato de áudio ainda não é suportado.";
  }
  if (
    audio.fileLength !== undefined &&
    Number(audio.fileLength) > MAX_TRANSCRIPTION_AUDIO_BYTES
  ) {
    throw new AudioSizeLimitError("Audio file exceeds the supported size limit.");
  }

  const audioBuffer = await downloadAudioWithinLimit(socket, message);
  return transcribeAudio(audioBuffer, mimeType);
}

async function startOnboardingInPrivate(
  socket: WASocket,
  chatId: string,
  userJid: string,
  message: WAMessage,
): Promise<void> {
  await startUserOnboarding(userJid);

  if (!isGroupChat(chatId)) {
    await socket.sendMessage(chatId, {
      text: renderBotReply(INTRODUCTION_MESSAGE),
    });
    return;
  }

  try {
    await socket.sendMessage(userJid, {
      text: renderBotReply(INTRODUCTION_MESSAGE),
    });
    await sendReply(
      socket,
      chatId,
      true,
      message,
      "Olá! Enviei-te uma mensagem privada para configurar o teu perfil.",
    );
  } catch (error) {
    console.warn(
      "Could not start private onboarding for a group participant.",
      error instanceof Error ? error.message : "Unknown error.",
    );
    await sendReply(
      socket,
      chatId,
      true,
      message,
      "Para configurar o teu perfil em privado, envia-me uma mensagem directa. Depois poderás usar-me neste grupo.",
    );
  }
}

function getDecisionReply(
  decision: UserTextDecision,
  displayName: string,
): string {
  switch (decision.intent) {
    case "chat":
      return decision.reply;
    case "menu":
      return "Aqui está o menu de opções.";
    case "transcribe_audio":
      return "Claro! Envia a mensagem de áudio que queres transcrever.";
    case "download_video":
      return "O download de vídeos ainda está em desenvolvimento. Aviso-te quando estiver disponível.";
    case "media_processing":
      return "O processamento multimédia ainda está em desenvolvimento.";
    case "unknown":
      return decision.reply;
    case "name_valid":
      return [
        `✦ Prazer em conhecer-te, ${decision.preferredName}!`,
        "A tua sessão está pronta.",
        "Podes fazer uma pergunta directamente ou escolher uma funcionalidade no menu.",
      ].join("\n\n");
    case "name_invalid":
      return decision.reply;
  }
}

async function handlePendingOnboarding(
  socket: WASocket,
  chatId: string,
  userJid: string,
  isGroup: boolean,
  message: WAMessage,
  text: string | undefined,
): Promise<void> {
  if (isGroup) {
    await sendReply(
      socket,
      chatId,
      true,
      message,
      "A configuração do teu perfil continua no privado. Responde à mensagem que te enviei para começares a usar as opções neste grupo.",
    );
    return;
  }

  if (!text) {
    await socket.sendMessage(chatId, {
      text: renderBotReply(
        "Como gostarias que eu te chamasse? Podes responder com o teu nome ou uma alcunha curta.",
      ),
    });
    return;
  }

  await socket.sendPresenceUpdate("composing", chatId).catch(() => undefined);
  await socket.sendMessage(chatId, {
    text: renderBotReply("Obrigado! Estou a validar como gostarias que te chamasse."),
  });

  let decision: UserTextDecision;
  try {
    decision = await routeUserText(text, "awaiting_name", userJid);
  } catch (error) {
    console.error(
      "Name validation request failed.",
      error instanceof Error ? error.message : "Unknown error.",
    );
    await socket.sendPresenceUpdate("paused", chatId).catch(() => undefined);
    await socket.sendMessage(chatId, {
      text: renderBotReply(
        "A validação está a demorar. Ainda não guardei o nome; podes enviá-lo novamente daqui a pouco.",
      ),
    });
    return;
  }
  await socket.sendPresenceUpdate("paused", chatId).catch(() => undefined);

  if (decision.intent === "name_valid") {
    await completeUserOnboarding(userJid, decision.preferredName);
    await socket.sendMessage(chatId, {
      text: renderBotReply(getDecisionReply(decision, decision.preferredName)),
    });
    await sendMainMenu(
      socket,
      chatId,
      false,
      undefined,
      decision.preferredName,
    );
    return;
  }

  const reply =
    decision.intent === "name_invalid"
      ? decision.reply
      : "Como gostarias que eu te chamasse? Podes indicar o teu nome ou uma alcunha curta.";
  await socket.sendMessage(chatId, { text: renderBotReply(reply) });
}

async function handleReadyUser(
  socket: WASocket,
  chatId: string,
  userJid: string,
  isGroup: boolean,
  message: WAMessage,
  text: string | undefined,
  profile: UserProfile,
): Promise<void> {
  const content = normalizeMessageContent(message.message);
  const displayName = profile.display_name ?? "";
  const conversationKey = getConversationKey(chatId, userJid);
  let state = await getConversationState(conversationKey);
  const normalizedText = text?.trim().toLowerCase();

  if (normalizedText === "!sair") {
    if (state.interaction_mode === "chat") {
      await saveConversationState(conversationKey, {
        interaction_mode: "navigation",
        pending_action: null,
        clearGeminiHistory: true,
      });
      await sendReply(
        socket,
        chatId,
        isGroup,
        message,
        "✦ Saíste do modo de conversa com IA. Podes voltar quando quiseres.",
      );
      await sendMainMenu(socket, chatId, isGroup, message, displayName);
    } else {
      await sendReply(
        socket,
        chatId,
        isGroup,
        message,
        "Já estás na navegação. Escolhe uma opção ou envia uma pergunta.",
      );
    }
    return;
  }

  if (normalizedText === "!menu") {
    await sendMainMenu(socket, chatId, isGroup, message, displayName);
    return;
  }
  if (normalizedText === "!ajuda" || normalizedText === "!help") {
    await sendReply(socket, chatId, isGroup, message, renderHelp(displayName));
    return;
  }
  if (normalizedText === "!cancelar") {
    if (state.pending_action) {
      await saveConversationState(conversationKey, {
        interaction_mode: state.interaction_mode,
        pending_action: null,
      });
      state = { ...state, pending_action: null };
      await sendReply(
        socket,
        chatId,
        isGroup,
        message,
        state.interaction_mode === "chat"
          ? "✓ Operação cancelada. Continuamos na conversa com IA."
          : "✓ Operação cancelada. Continuamos na navegação.",
      );
    } else {
      await sendReply(
        socket,
        chatId,
        isGroup,
        message,
        "Não há nenhuma operação pendente para cancelar.",
      );
    }
    return;
  }

  const menuSelection =
    getMenuSelection(message) ?? getNumberedMenuSelection(text);

  const identityReply = getIdentityQuestionReply(text, displayName || null);
  if (identityReply) {
    await sendReply(socket, chatId, isGroup, message, identityReply);
    return;
  }

  if (menuSelection === "chat") {
    await saveConversationState(conversationKey, {
      interaction_mode: "chat",
      pending_action: null,
    });
    await sendReply(
      socket,
      chatId,
      isGroup,
      message,
      `Claro${displayName ? `, ${displayName}` : ""}! Sobre o que gostarias de conversar? Para sair da conversa com IA, escreve !sair.`,
    );
    return;
  }
  if (menuSelection === "transcribe_audio") {
    await saveConversationState(conversationKey, {
      interaction_mode: state.interaction_mode,
      pending_action: "transcribe_audio",
    });
    await sendReply(
      socket,
      chatId,
      isGroup,
      message,
      "Claro! Envia a mensagem de áudio que queres transcrever.",
    );
    return;
  }
  if (menuSelection === "download_video" || menuSelection === "process_media") {
    await sendReply(
      socket,
      chatId,
      isGroup,
      message,
      menuSelection === "download_video"
        ? "O download de vídeos ainda está em desenvolvimento. Aviso-te quando estiver disponível."
        : "O processamento multimédia ainda está em desenvolvimento.",
    );
    await sendMainMenu(socket, chatId, isGroup, message, displayName);
    return;
  }
  if (menuSelection === "help") {
    await sendReply(
      socket,
      chatId,
      isGroup,
      message,
      renderHelp(displayName),
    );
    return;
  }
  if (menuSelection === "games") {
    await sendReply(
      socket,
      chatId,
      isGroup,
      message,
      "Os jogos estão planeados e estarão disponíveis em breve!",
    );
    return;
  }

  if (content?.audioMessage) {
    let responseText: string;
    try {
      responseText = await transcribeIncomingAudio(socket, message);
      if (state.pending_action === "transcribe_audio") {
        await saveConversationState(conversationKey, {
          interaction_mode: state.interaction_mode,
          pending_action: null,
        });
      }
    } catch (error) {
      responseText =
        error instanceof AudioSizeLimitError
          ? "O áudio excede o limite de tamanho permitido."
          : "Não consegui transcrever esse áudio. Tenta enviar uma nota de voz mais curta ou tenta novamente.";
      console.error(
        "Failed to process incoming WhatsApp audio.",
        error instanceof Error ? error.message : "Unknown error.",
      );
    }
    await sendReply(socket, chatId, isGroup, message, responseText);
    return;
  }

  if (state.pending_action === "transcribe_audio") {
    await sendReply(
      socket,
      chatId,
      isGroup,
      message,
      "Ainda aguardo a nota de voz. Envia o áudio ou escreve !cancelar para interromper.",
    );
    return;
  }

  if (content?.videoMessage) {
    await sendReply(
      socket,
      chatId,
      isGroup,
      message,
      "O processamento e download de vídeos ainda estão em desenvolvimento.",
    );
    await sendMainMenu(socket, chatId, isGroup, message, displayName);
    return;
  }

  if (!text) return;
  await socket.sendPresenceUpdate("composing", chatId).catch(() => undefined);
  let responseText: string;
  try {
    if (state.interaction_mode === "chat") {
      responseText = await chatWithAI(text, conversationKey);
    } else {
      const decision = await routeUserText(
        text,
        "ready",
        conversationKey,
      );
      if (decision.intent === "chat") {
        await saveConversationState(conversationKey, {
          interaction_mode: "chat",
          pending_action: null,
        });
      } else if (decision.intent === "transcribe_audio") {
        await saveConversationState(conversationKey, {
          interaction_mode: "navigation",
          pending_action: "transcribe_audio",
        });
      } else if (decision.intent === "menu") {
        await socket.sendPresenceUpdate("paused", chatId).catch(() => undefined);
        await sendMainMenu(socket, chatId, isGroup, message, displayName);
        return;
      }
      responseText = getDecisionReply(decision, displayName);
    }
  } catch (error) {
    console.error(
      "Gemini text routing request failed.",
      error instanceof Error ? error.message : "Unknown error.",
    );
    responseText =
      "A resposta está a demorar mais do que o esperado. Tenta enviar a mensagem novamente daqui a pouco.";
  }
  await socket.sendPresenceUpdate("paused", chatId).catch(() => undefined);
  await sendReply(socket, chatId, isGroup, message, responseText);
}

async function handleMessage(socket: WASocket, message: WAMessage): Promise<void> {
  const chatId = message.key.remoteJid;
  const messageId = message.key.id;
  if (message.key.fromMe || !chatId || !messageId) return;

  const content = normalizeMessageContent(message.message);
  const text = getTextContent(message);
  if (!text && !content?.audioMessage && !content?.videoMessage) return;

  const uniqueId = `${chatId}:${messageId}`;
  if (processedMessageIds.has(uniqueId)) return;
  rememberMessage(uniqueId);

  const isGroup = isGroupChat(chatId);
  const userJid = getUserJid(message, chatId, isGroup);
  if (!userJid) {
    console.warn("Could not identify the sender of a group message.");
    return;
  }

  console.log("Incoming WhatsApp message received.");
  const profile = await getUserProfile(userJid);
  if (!profile) {
    await startOnboardingInPrivate(socket, chatId, userJid, message);
    return;
  }

  if (profile.onboarding_state !== "ready" || !profile.display_name) {
    await handlePendingOnboarding(
      socket,
      chatId,
      userJid,
      isGroup,
      message,
      text,
    );
    return;
  }

  await handleReadyUser(
    socket,
    chatId,
    userJid,
    isGroup,
    message,
    text,
    profile,
  );
}

async function handleMessageSafely(
  socket: WASocket,
  message: WAMessage,
): Promise<void> {
  try {
    await handleMessage(socket, message);
  } catch (error) {
    console.error(
      "Failed to handle incoming WhatsApp message.",
      error instanceof Error ? error.message : "Unknown error.",
    );
    const chatId = message.key.remoteJid;
    if (chatId && !message.key.fromMe) {
      try {
        await socket.sendMessage(chatId, {
          text: renderBotReply(
            "Tive uma dificuldade ao processar a mensagem. Tenta novamente daqui a pouco.",
          ),
        });
      } catch (sendError) {
        console.error(
          "Could not send the message-processing error reply.",
          sendError instanceof Error ? sendError.message : "Unknown error.",
        );
      }
    }
  }
}

export async function handleIncomingMessages(
  socket: WASocket,
  messages: WAMessage[],
): Promise<void> {
  for (const message of messages) {
    const chatId = message.key.remoteJid;
    const queueKey = chatId
      ? getUserJid(message, chatId, isGroupChat(chatId))
      : undefined;
    if (!queueKey) {
      await handleMessageSafely(socket, message);
      continue;
    }

    const previous = userMessageQueues.get(queueKey) ?? Promise.resolve();
    const current = previous
      .catch(() => undefined)
      .then(() => handleMessageSafely(socket, message));
    userMessageQueues.set(queueKey, current);

    try {
      await current;
    } finally {
      if (userMessageQueues.get(queueKey) === current) {
        userMessageQueues.delete(queueKey);
      }
    }
  }
}
