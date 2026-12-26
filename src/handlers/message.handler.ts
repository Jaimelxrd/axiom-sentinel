import {
  downloadMediaMessage,
  getInteractiveResponse,
  normalizeMessageContent,
  type WASocket,
  type WAMessage,
} from "@whiskeysockets/baileys";
import {
  buildMainMenuMessage,
  renderSubmenu,
  renderBotReply,
  renderHelp,
  renderMainMenu,
  parseMenuCommand,
  parseGlobalCommand,
  type MenuSection,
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
  summarizeConversationWithAI,
  transcribeAudio,
  type UserTextDecision,
} from "../services/ai.service.js";
import { getIdentityQuestionReply } from "../services/identity.service.js";
import { getFeatureCapabilities, isConfiguredOwner } from "../services/capabilities.service.js";
import { calculateRequest } from "../services/calculator.service.js";
import { runAiTask, searchWeb } from "../services/ai.service.js";
import { createSticker } from "../services/sticker.service.js";
import { downloadPublicVideo } from "../services/video-download.service.js";
import { handleTaskRequest, parseTaskRequest } from "../services/task.service.js";
import {
  cancelReminder,
  listReminders,
  recordUsage,
} from "../database/productivity.repository.js";
import { createReminderFromText } from "../services/reminder.service.js";
import { getSystemStatus, getPingResult } from "../services/system.service.js";
import { renderPersonalProfile } from "../services/profile.service.js";
import { getOwnerDashboard } from "../services/owner.service.js";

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
  "Escolhe uma funcionalidade no menu para começar. A conversa livre só fica activa depois de escolheres Conversar com IA.",
  "",
  "◆ Como gostarias que eu te chamasse?",
].join("\n");

class AudioSizeLimitError extends Error {}

function getTextContent(message: WAMessage): string | undefined {
  const content = normalizeMessageContent(message.message);
  const text =
    content?.conversation ??
    content?.extendedTextMessage?.text ??
    content?.imageMessage?.caption ??
    content?.videoMessage?.caption;
  return text?.trim() || undefined;
}

type MenuSelection =
  | `section_${MenuSection}`
  | "chat"
  | "transcribe_audio"
  | "create_sticker"
  | "download_video"
  | "help"
  | "profile"
  | "status"
  | "owner";

function getMenuSelection(message: WAMessage): MenuSelection | undefined {
  const response = getInteractiveResponse(message);
  if (response?.type !== "list" && response?.type !== "native_flow") {
    return undefined;
  }

  const menuSelections: Record<string, MenuSelection> = {
    menu_section_ai: "section_ai",
    menu_section_media: "section_media",
    menu_section_tools: "section_tools",
    menu_section_account: "section_account",
    menu_chat: "chat",
    menu_transcribe_audio: "transcribe_audio",
    menu_download_video: "download_video",
    menu_create_sticker: "create_sticker",
    menu_help: "help",
    menu_profile: "profile",
    menu_status: "status",
    menu_owner: "owner",
  };
  return response.id ? menuSelections[response.id] : undefined;
}

function getNumberedMenuSelection(text: string | undefined): MenuSelection | undefined {
  const numberedSelections: Record<string, MenuSelection> = {
    "1": "section_ai",
    "2": "section_media",
    "3": "section_tools",
    "4": "section_account",
    "5": "section_account",
    "6": "help",
  };
  return text ? numberedSelections[text.trim()] : undefined;
}

function getWebSearchQuery(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const match = text.trim().match(
    /^(?:!pesquisar|!search|pesquisa(?: na internet)?|procura na internet|search the web)\s+(.+)$/i,
  );
  return match?.[1]?.trim();
}

function getRequestedAiTask(text: string | undefined):
  | { task: "summarize"; input: string }
  | { task: "translate"; input: string }
  | { task: "programming"; input: string }
  | undefined {
  if (!text) return undefined;
  const summary = text.match(/^!resumir\s+(.+)$/is);
  if (summary) return { task: "summarize", input: summary[1]!.trim() };

  const translation = text.match(/^!traduzir\s+(?:para\s+)?([^|]+)\|\s*([\s\S]+)$/i);
  if (translation) {
    return {
      task: "translate",
      input: `Idioma de destino: ${translation[1]!.trim()}\n\nTexto:\n${translation[2]!.trim()}`,
    };
  }

  const programming = text.match(/^!codigo\s+(.+)$/is);
  if (programming) return { task: "programming", input: programming[1]!.trim() };

  const naturalSummary = text.match(/^(?:resume|resumir|faz um resumo de|faz um resumo do texto)\s*(?:isto|isso|o seguinte texto)?\s*[:\n-]\s*([\s\S]+)$/i);
  if (naturalSummary) return { task: "summarize", input: naturalSummary[1]!.trim() };

  const naturalTranslation = text.match(/^(?:traduz|traduza)\s+(?:isto\s+)?para\s+([^:\n]+)\s*[:\n]\s*([\s\S]+)$/i);
  if (naturalTranslation) {
    return {
      task: "translate",
      input: `Idioma de destino: ${naturalTranslation[1]!.trim()}\n\nTexto:\n${naturalTranslation[2]!.trim()}`,
    };
  }

  const naturalProgramming = text.match(/^(?:explica|corrige|analisa)\s+(?:este\s+)?(?:erro|c[oó]digo)\s*[:\n]\s*([\s\S]+)$/i);
  if (naturalProgramming) return { task: "programming", input: naturalProgramming[1]!.trim() };
  return undefined;
}

function getVideoUrl(text: string | undefined): string | undefined {
  if (!text) return undefined;
  if (/^!video\s+/i.test(text)) return text.replace(/^!video\s+/i, "").trim();
  return undefined;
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
  const senderJid = getUserJid(message, chatId, isGroup);
  if (senderJid && isConfiguredOwner(senderJid) && !/\bsenhor\b/i.test(text.slice(0, 100))) {
    text = `Senhor, ${text}`;
  }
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
  userJid: string,
): Promise<void> {
  const greetingName = isConfiguredOwner(userJid) ? "Senhor" : displayName;
  const capabilities = await getFeatureCapabilities(userJid);
  const menuMessage = buildMainMenuMessage(greetingName, capabilities);
  const textMenu = renderMainMenu(greetingName, capabilities);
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

async function sendSubmenu(
  socket: WASocket,
  chatId: string,
  isGroup: boolean,
  message: WAMessage,
  userJid: string,
  section: MenuSection,
): Promise<void> {
  const capabilities = await getFeatureCapabilities(userJid);
  await sendReply(
    socket,
    chatId,
    isGroup,
    message,
    renderSubmenu(section, capabilities),
  );
}

async function clearPendingOperation(
  conversationKey: string,
  state: Awaited<ReturnType<typeof getConversationState>>,
): Promise<Awaited<ReturnType<typeof getConversationState>>> {
  if (!state.pending_action) return state;
  await saveConversationState(conversationKey, {
    interaction_mode: state.interaction_mode,
    pending_action: null,
  });
  return { ...state, pending_action: null };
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
      return "Envia um link HTTPS público de YouTube, Vimeo ou TikTok. Não consigo aceder a conteúdo privado, autenticado ou pago.";
    case "media_processing":
      return "Envia uma imagem para eu preparar uma figurinha. Podes cancelar com !cancelar.";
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
      userJid,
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
  const ownerAuthenticated = isConfiguredOwner(userJid);
  const greetingName = ownerAuthenticated ? "Senhor" : displayName;
  const conversationKey = getConversationKey(chatId, userJid);
  let state = await getConversationState(conversationKey);
  const normalizedText = text?.trim().toLowerCase();
  const globalCommand = parseGlobalCommand(text);

  if (globalCommand === "exit") {
    await saveConversationState(conversationKey, {
      interaction_mode: "navigation",
      pending_action: null,
      clearGeminiHistory: true,
    });
    await sendReply(socket, chatId, isGroup, message, "✦ Sessão encerrada. Escolhe uma funcionalidade no menu quando quiseres continuar.");
    await sendMainMenu(socket, chatId, isGroup, message, greetingName, userJid);
    return;
  }

  if (globalCommand === "menu") {
    await saveConversationState(conversationKey, {
      interaction_mode: "navigation",
      pending_action: null,
      clearGeminiHistory: state.interaction_mode === "chat",
    });
    await sendMainMenu(socket, chatId, isGroup, message, greetingName, userJid);
    return;
  }
  const requestedSection = parseMenuCommand(text);
  if (requestedSection) {
    const nextMode = requestedSection === "tools" ? "feature" : "navigation";
    await saveConversationState(conversationKey, {
      interaction_mode: nextMode,
      pending_action: requestedSection === "tools" ? "tools" : null,
      clearGeminiHistory: state.interaction_mode === "chat",
    });
    await sendSubmenu(socket, chatId, isGroup, message, userJid, requestedSection);
    return;
  }
  if (/^!menu\s+\S+/i.test(text ?? "")) {
    await sendReply(socket, chatId, isGroup, message, "Não reconheci essa categoria. Usa !menu ai, !menu media, !menu tools ou !menu account.");
    return;
  }
  if (globalCommand === "help") {
    const capabilities = await getFeatureCapabilities(userJid);
    await sendReply(socket, chatId, isGroup, message, renderHelp(ownerAuthenticated ? undefined : displayName, capabilities));
    return;
  }
  if (globalCommand === "status") {
    await sendReply(socket, chatId, isGroup, message, await getSystemStatus());
    return;
  }
  if (globalCommand === "ping") {
    await sendReply(socket, chatId, isGroup, message, getPingResult(process.hrtime.bigint()));
    return;
  }
  if (globalCommand === "profile") {
    await sendReply(socket, chatId, isGroup, message, await renderPersonalProfile(profile));
    return;
  }
  if (globalCommand === "owner") {
    const capabilities = await getFeatureCapabilities(userJid);
    if (!capabilities.owner) {
      await sendReply(socket, chatId, isGroup, message, "Sem autorização para executar este comando.");
      return;
    }
    await sendReply(socket, chatId, isGroup, message, await getOwnerDashboard());
    return;
  }
  if (globalCommand === "cancel") {
    if (state.pending_action || state.interaction_mode === "feature") {
      await saveConversationState(conversationKey, {
        interaction_mode: state.interaction_mode === "feature" ? "navigation" : state.interaction_mode,
        pending_action: null,
      });
      state = state.interaction_mode === "feature"
        ? { ...state, interaction_mode: "navigation", pending_action: null }
        : { ...state, pending_action: null };
      await sendReply(
        socket,
        chatId,
        isGroup,
        message,
        state.interaction_mode === "chat"
          ? "✓ Operação cancelada. Continuamos na conversa com IA."
          : "✓ Operação cancelada. Voltaste à navegação.",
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

  if (menuSelection?.startsWith("section_")) {
    const section = menuSelection.slice("section_".length) as MenuSection;
    await saveConversationState(conversationKey, {
      interaction_mode: section === "tools" ? "feature" : "navigation",
      pending_action: section === "tools" ? "tools" : null,
      clearGeminiHistory: state.interaction_mode === "chat",
    });
    await sendSubmenu(
      socket,
      chatId,
      isGroup,
      message,
      userJid,
      section,
    );
    return;
  }

  if (normalizedText === "!conversar" || normalizedText === "!ia") {
    await saveConversationState(conversationKey, {
      interaction_mode: "chat",
      pending_action: null,
    });
    await sendReply(
      socket,
      chatId,
      isGroup,
      message,
      `Claro${greetingName ? `, ${greetingName}` : ""}. A conversa com IA está activa. Escreve !sair para terminar.`,
    );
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
      `Claro${greetingName ? `, ${greetingName}` : ""}. A conversa com IA está activa. Escreve !sair para terminar.`,
    );
    return;
  }
  if (normalizedText === "!transcrever" || normalizedText === "!audio") {
    await saveConversationState(conversationKey, {
      interaction_mode: "feature",
      pending_action: "transcribe_audio",
    });
    await sendReply(socket, chatId, isGroup, message, "Envia a nota de voz que queres transcrever. Usa !cancelar para sair desta funcionalidade.");
    return;
  }
  if (menuSelection === "transcribe_audio") {
    await saveConversationState(conversationKey, {
      interaction_mode: "feature",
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
  if (menuSelection === "create_sticker") {
    await saveConversationState(conversationKey, {
      interaction_mode: "feature",
      pending_action: "create_sticker",
    });
    await sendReply(socket, chatId, isGroup, message, "Envia uma imagem para eu preparar a figurinha. Podes cancelar com !cancelar.");
    return;
  }
  if (menuSelection === "download_video") {
    await saveConversationState(conversationKey, {
      interaction_mode: "feature",
      pending_action: "download_video",
    });
    await sendReply(
      socket,
      chatId,
      isGroup,
      message,
      "Envia um link HTTPS público de YouTube, Vimeo ou TikTok. Não consigo aceder a conteúdo privado, autenticado ou pago.",
    );
    return;
  }
  if (menuSelection === "help") {
    await sendReply(
      socket,
      chatId,
      isGroup,
      message,
      renderHelp(ownerAuthenticated ? undefined : displayName, await getFeatureCapabilities(userJid)),
    );
    return;
  }

  const explicitFeatureCommand = Boolean(
    normalizedText && /^(?:!sticker|!video(?:\s|$)|!resumir(?:-conversa)?(?:\s|$)|!traduzir(?:\s|$)|!pesquisar(?:\s|$)|!search(?:\s|$)|!tarefa(?:s)?(?:\s|$)|!task(?:s)?(?:\s|$)|!concluir(?:\s|$)|!complete(?:\s|$)|!apagar-tarefa(?:\s|$)|!cancelar-tarefa(?:\s|$)|!cancel-task(?:\s|$)|!lembrete(?:s)?(?:\s|$)|!cancelar-lembrete(?:\s|$)|!calcular(?:\s|$))/.test(normalizedText),
  );
  if (state.interaction_mode === "navigation" && !explicitFeatureCommand) {
    await sendMainMenu(socket, chatId, isGroup, message, greetingName, userJid);
    return;
  }

  const identityReply = getIdentityQuestionReply(text, greetingName || null);
  if (identityReply && state.interaction_mode === "chat") {
    await sendReply(socket, chatId, isGroup, message, identityReply);
    return;
  }

  if (state.interaction_mode === "chat") {
    if (!text) return;
    await socket.sendPresenceUpdate("composing", chatId).catch(() => undefined);
    try {
      await sendReply(socket, chatId, isGroup, message, await chatWithAI(text, conversationKey, ownerAuthenticated));
    } catch (error) {
      console.error("Gemini conversation request failed.", error instanceof Error ? error.message : "Unknown error.");
      await sendReply(socket, chatId, isGroup, message, "A IA está indisponível neste momento. Tenta novamente mais tarde.");
    } finally {
      await socket.sendPresenceUpdate("paused", chatId).catch(() => undefined);
    }
    return;
  }

  if (content?.imageMessage && (
    state.pending_action === "create_sticker" ||
    /^!sticker\b/i.test(text ?? "")
  )) {
    try {
      const image = Buffer.from(await downloadMediaMessage(message, "buffer", {}, {
        logger: socket.logger,
        reuploadRequest: socket.updateMediaMessage,
      }));
      const sticker = await createSticker(image);
      await socket.sendMessage(chatId, { sticker }, isGroup ? { quoted: message } : undefined);
      await recordUsage(userJid, "create_sticker");
    } catch (error) {
      await sendReply(socket, chatId, isGroup, message, error instanceof Error ? error.message : "Não consegui criar a figurinha a partir desta imagem.");
    } finally {
      await saveConversationState(conversationKey, { interaction_mode: "navigation", pending_action: null });
    }
    return;
  }
  if (normalizedText === "!sticker") {
    await saveConversationState(conversationKey, { interaction_mode: "feature", pending_action: "create_sticker" });
    await sendReply(socket, chatId, isGroup, message, "Envia uma imagem para eu preparar a figurinha. Podes cancelar com !cancelar.");
    return;
  }
  if (normalizedText === "!video") {
    await saveConversationState(conversationKey, { interaction_mode: "feature", pending_action: "download_video" });
    await sendReply(socket, chatId, isGroup, message, "Envia um link HTTPS público suportado. Usa !cancelar para sair desta funcionalidade.");
    return;
  }

  if (content?.audioMessage && state.pending_action === "transcribe_audio") {
    let responseText: string;
    try {
      responseText = await transcribeIncomingAudio(socket, message);
      await recordUsage(userJid, "transcribe_audio");
      if (state.pending_action === "transcribe_audio") {
        await saveConversationState(conversationKey, {
          interaction_mode: "navigation",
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
  if (state.pending_action === "create_sticker" && !content?.imageMessage) {
    await sendReply(socket, chatId, isGroup, message, "Ainda aguardo uma imagem para criar a figurinha. Envia a imagem ou escreve !cancelar.");
    return;
  }

  const videoUrl = getVideoUrl(text);
  if (videoUrl || state.pending_action === "download_video") {
    if (!videoUrl) {
      await sendReply(socket, chatId, isGroup, message, "Ainda aguardo um link HTTPS público suportado. Escreve !cancelar para interromper.");
      return;
    }
    try {
      await socket.sendPresenceUpdate("composing", chatId).catch(() => undefined);
      const video = await downloadPublicVideo(videoUrl);
      await socket.sendMessage(chatId, {
        video: video.buffer,
        mimetype: "video/mp4",
        caption: "◈ AXIOM SENTINEL · vídeo preparado",
      }, isGroup ? { quoted: message } : undefined);
      await recordUsage(userJid, "download_video");
    } catch (error) {
      await sendReply(socket, chatId, isGroup, message, error instanceof Error ? `Não consegui descarregar esse vídeo: ${error.message}` : "Não consegui descarregar esse vídeo.");
    } finally {
      await socket.sendPresenceUpdate("paused", chatId).catch(() => undefined);
      if (state.pending_action === "download_video") {
        await saveConversationState(conversationKey, { interaction_mode: "navigation", pending_action: null });
      }
    }
    return;
  }

  if (!text) return;
  const toolsFeatureActive =
    state.interaction_mode === "feature" && state.pending_action === "tools";
  if (!toolsFeatureActive && /^(?:!resumir-conversa|resume(?:-me)?\s+(?:a\s+)?(?:esta\s+|nossa\s+)?conversa|faz\s+um\s+resumo\s+(?:da\s+)?conversa)$/i.test(text.trim())) {
    try {
      const summary = await summarizeConversationWithAI(conversationKey);
      await recordUsage(userJid, "summarize_conversation");
      await sendReply(socket, chatId, isGroup, message, summary);
    } catch (error) {
      await sendReply(socket, chatId, isGroup, message, error instanceof Error ? `Não consegui resumir a conversa: ${error.message}` : "Não consegui resumir a conversa agora.");
    }
    return;
  }
  const taskRequest = parseTaskRequest(text);
  if (taskRequest) {
    try {
      const taskReply = await handleTaskRequest(userJid, taskRequest);
      await recordUsage(userJid, "task");
      await sendReply(socket, chatId, isGroup, message, taskReply);
    } catch (error) {
      await sendReply(socket, chatId, isGroup, message, error instanceof Error ? error.message : "As tarefas estão indisponíveis. Verifica a configuração Supabase.");
    }
    return;
  }
  if (/^!lembretes$/i.test(text.trim())) {
    try {
      const reminders = await listReminders(userJid);
      await sendReply(socket, chatId, isGroup, message, reminders.length
        ? reminders.map((item) => `${new Date(item.remind_at).toLocaleString("pt-MZ", { timeZone: item.timezone })} · ${item.message}\nID: ${item.id}`).join("\n\n")
        : "Não tens lembretes pendentes.");
    } catch (error) {
      await sendReply(socket, chatId, isGroup, message, error instanceof Error ? error.message : "Lembretes indisponíveis.");
    }
    return;
  }
  const cancelReminderId = text.trim().match(/^!cancelar-lembrete\s+([\da-f-]{36})$/i)?.[1];
  if (cancelReminderId) {
    const cancelled = await cancelReminder(userJid, cancelReminderId).catch(() => null);
    await sendReply(socket, chatId, isGroup, message, cancelled ? "Lembrete cancelado." : "Não encontrei esse lembrete pendente no teu perfil.");
    return;
  }
  const reminder = await createReminderFromText(userJid, text).catch(() => undefined);
  if (reminder) {
    await recordUsage(userJid, "create_reminder");
    await sendReply(socket, chatId, isGroup, message, `Lembrete criado para ${new Date(reminder.remind_at).toLocaleString("pt-MZ", { timeZone: reminder.timezone })}.\n${reminder.message}\nID: ${reminder.id}`);
    return;
  }
  if (/^(?:!lembrete|lembra(?:-me)?\s)/i.test(text.trim())) {
    await sendReply(socket, chatId, isGroup, message, "Não consegui interpretar a data e hora. Exemplo: Lembra-me amanhã às 9h de estudar Java.");
    return;
  }
  const calculation = calculateRequest(text);
  if (calculation) {
    await recordUsage(userJid, "calculator");
    await sendReply(socket, chatId, isGroup, message, calculation);
    return;
  }
  const searchQuery = toolsFeatureActive ? undefined : getWebSearchQuery(text);
  if (searchQuery) {
    try {
      await socket.sendPresenceUpdate("composing", chatId).catch(() => undefined);
      const result = await searchWeb(searchQuery);
      await recordUsage(userJid, "web_search");
      await socket.sendPresenceUpdate("paused", chatId).catch(() => undefined);
      await sendReply(socket, chatId, isGroup, message, result);
    } catch (error) {
      await socket.sendPresenceUpdate("paused", chatId).catch(() => undefined);
      await sendReply(socket, chatId, isGroup, message, error instanceof Error ? `A pesquisa falhou: ${error.message}` : "A pesquisa na internet está indisponível.");
    }
    return;
  }
  const aiTask = toolsFeatureActive ? undefined : getRequestedAiTask(text);
  if (aiTask) {
    try {
      const result = await runAiTask(aiTask.task, aiTask.input);
      await recordUsage(userJid, aiTask.task);
      await sendReply(socket, chatId, isGroup, message, result);
    } catch (error) {
      await sendReply(socket, chatId, isGroup, message, error instanceof Error ? `A tarefa de IA falhou: ${error.message}` : "A tarefa de IA está indisponível.");
    }
    return;
  }
  await sendReply(
    socket,
    chatId,
    isGroup,
    message,
    state.interaction_mode === "feature" && state.pending_action === "tools"
      ? "Esta área aceita cálculos, tarefas e lembretes. Usa !menu para regressar ou escolhe outra funcionalidade."
      : "Não reconheci uma acção desta funcionalidade. Usa !menu para escolher outra.",
  );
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
  const readyProfile = profile?.onboarding_state === "ready" && Boolean(profile.display_name);
  if (!readyProfile) {
    const globalCommand = parseGlobalCommand(text);
    const requestedSection = parseMenuCommand(text);
    const name = profile?.display_name ?? "";

    if (globalCommand === "menu") {
      const conversationKey = getConversationKey(chatId, userJid);
      const state = await getConversationState(conversationKey);
      await clearPendingOperation(conversationKey, state);
      await sendMainMenu(socket, chatId, isGroup, message, name, userJid);
      return;
    }
    if (requestedSection) {
      const conversationKey = getConversationKey(chatId, userJid);
      const state = await getConversationState(conversationKey);
      await clearPendingOperation(conversationKey, state);
      await sendSubmenu(socket, chatId, isGroup, message, userJid, requestedSection);
      return;
    }
    if (globalCommand === "help") {
      await sendReply(socket, chatId, isGroup, message, renderHelp(name, await getFeatureCapabilities(userJid)));
      return;
    }
    if (globalCommand === "status") {
      await sendReply(socket, chatId, isGroup, message, await getSystemStatus());
      return;
    }
    if (globalCommand === "ping") {
      await sendReply(socket, chatId, isGroup, message, getPingResult(process.hrtime.bigint()));
      return;
    }
    if (globalCommand === "exit" || globalCommand === "cancel") {
      const conversationKey = getConversationKey(chatId, userJid);
      const state = await getConversationState(conversationKey);
      if (state.interaction_mode === "chat" || state.pending_action) {
        await saveConversationState(conversationKey, {
          interaction_mode: globalCommand === "exit" || state.interaction_mode === "feature"
            ? "navigation"
            : state.interaction_mode,
          pending_action: null,
          ...(globalCommand === "exit" ? { clearGeminiHistory: true } : {}),
        });
        await sendReply(socket, chatId, isGroup, message, globalCommand === "exit"
          ? "Saíste do modo de conversa com IA."
          : "Operação cancelada.");
      } else {
        await sendReply(socket, chatId, isGroup, message, "Não há uma conversa ou operação activa para terminar.");
      }
      return;
    }
    if (globalCommand === "profile") {
      await sendReply(socket, chatId, isGroup, message, "Termina primeiro a configuração do teu perfil e depois usa !perfil.");
      return;
    }
  }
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
