import {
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
  parseMenuActionSelection,
  parseGlobalCommand,
  type MenuAction,
  type MenuSection,
} from "../commands/command.handler.js";
import {
  getConversationState,
  saveConversationState,
  type PendingAction,
} from "../database/conversation.repository.js";
import {
  completeUserOnboarding,
  getUserProfile,
  startUserOnboarding,
  type UserProfile,
} from "../database/user-profile.repository.js";
import {
  chatWithAI,
  routeUserText,
  summarizeConversationWithAI,
  type UserTextDecision,
} from "../services/ai.service.js";
import { getIdentityQuestionReply } from "../services/identity.service.js";
import { getFeatureCapabilities, isConfiguredOwner } from "../services/capabilities.service.js";
import { calculateRequest } from "../services/calculator.service.js";
import { runAiTask, searchWeb } from "../services/ai.service.js";
import { handleTaskRequest, parseTaskRequest } from "../services/task.service.js";
import {
  cancelReminder,
  listReminders,
  recordUsage,
  recordUsageResult,
} from "../database/productivity.repository.js";
import { createReminderFromText, parseReminderEditRequest } from "../services/reminder.service.js";
import { getSystemStatus, getPingResult } from "../services/system.service.js";
import { renderPersonalProfile } from "../services/profile.service.js";
import { isOwnerCommand, runOwnerCommand } from "../services/owner.service.js";
import { getOwnerPanelStorageStatus, isUserBlocked, recordMessageActivity } from "../database/productivity.repository.js";
import { recordWhatsAppMessage } from "../services/system.service.js";
import { handleActiveFeature } from "./feature.handler.js";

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

function getTextContent(message: WAMessage): string | undefined {
  const content = normalizeMessageContent(message.message);
  const text =
    content?.conversation ??
    content?.extendedTextMessage?.text ??
    content?.imageMessage?.caption ??
    content?.videoMessage?.caption;
  return text?.trim() || undefined;
}

function getMenuSelection(message: WAMessage): MenuAction | undefined {
  const response = getInteractiveResponse(message);
  if (response?.type !== "list" && response?.type !== "native_flow") {
    return undefined;
  }

  const menuSelections: Record<string, MenuAction> = {
    menu_section_ai: "section_ai",
    menu_section_media: "section_media",
    menu_section_tools: "section_tools",
    menu_section_account: "section_account",
    menu_chat: "chat",
    menu_summarize_text: "summarize_text",
    menu_summarize_conversation: "summarize_conversation",
    menu_translate: "translate",
    menu_web_search: "web_search",
    menu_programming: "programming",
    menu_transcribe_audio: "transcribe_audio",
    menu_download_video: "download_video",
    menu_calculator: "calculator",
    menu_tasks: "tasks",
    menu_reminders: "reminders",
    menu_create_sticker: "create_sticker",
    menu_help: "help",
    menu_profile: "profile",
    menu_status: "status",
  };
  return response.id ? menuSelections[response.id] : undefined;
}

function getWebSearchQuery(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const match = text.trim().match(
    /^(?:!pesquisar|!search|pesquisa(?: na internet)?|procura na internet|search the web)\s+(.+)$/i,
  );
  return match?.[1]?.trim();
}

const FEATURE_SETTING_KEY: Record<Exclude<PendingAction, null>, string> = {
  calculator: "calculator",
  download_video: "download_video",
  transcribe_audio: "transcribe_audio",
  create_sticker: "create_sticker",
  tasks: "task",
  reminders: "create_reminder",
  translate: "translate",
  summarize_text: "summarize",
  programming: "programming",
  web_search: "web_search",
  summarize_conversation: "summarize_conversation",
};

function isFeatureUsable(
  feature: Exclude<PendingAction, null> | "chat",
  capabilities: Awaited<ReturnType<typeof getFeatureCapabilities>>,
): boolean {
  const key = feature === "chat" ? "chat" : FEATURE_SETTING_KEY[feature];
  if (capabilities.featureEnabled[key] === false) return false;
  if (["chat", "summarize_text", "summarize_conversation", "translate", "web_search", "programming", "transcribe_audio"].includes(feature)) {
    if (!capabilities.geminiConfigured) return false;
  }
  if (feature === "download_video" && !capabilities.videoDownload) return false;
  if ((feature === "tasks" || feature === "reminders") && !capabilities.productivityStorage) return false;
  return true;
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
  } else {
    await socket.sendMessage(chatId, { text: formattedText });
  }
  if (senderJid) {
    recordWhatsAppMessage("sent");
    void recordMessageActivity(senderJid, "sent");
  }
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
  recordWhatsAppMessage("sent");
  void recordMessageActivity(userJid, "sent");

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
    recordWhatsAppMessage("sent");
    void recordMessageActivity(userJid, "sent");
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
    recordWhatsAppMessage("sent");
    void recordMessageActivity(userJid, "sent");
    return;
  }

  try {
    await socket.sendMessage(userJid, {
      text: renderBotReply(INTRODUCTION_MESSAGE),
    });
    recordWhatsAppMessage("sent");
    void recordMessageActivity(userJid, "sent");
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
      current_menu: null,
      pending_action: null,
      productivity_flow: null,
      clearGeminiHistory: true,
    });
    await sendReply(socket, chatId, isGroup, message, "✦ Sessão encerrada. Escolhe uma funcionalidade no menu quando quiseres continuar.");
    await sendMainMenu(socket, chatId, isGroup, message, greetingName, userJid);
    return;
  }

  if (globalCommand === "menu") {
    await saveConversationState(conversationKey, {
      interaction_mode: "navigation",
      current_menu: null,
      pending_action: null,
      productivity_flow: null,
      clearGeminiHistory: state.interaction_mode === "chat",
    });
    await sendMainMenu(socket, chatId, isGroup, message, greetingName, userJid);
    return;
  }
  const requestedSection = parseMenuCommand(text);
  if (requestedSection) {
    await saveConversationState(conversationKey, {
      interaction_mode: "navigation",
      current_menu: requestedSection,
      pending_action: null,
      productivity_flow: null,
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
  if (globalCommand === "cancel") {
    if (state.pending_action || state.interaction_mode === "feature") {
      await saveConversationState(conversationKey, {
        interaction_mode: state.interaction_mode === "feature" ? "navigation" : state.interaction_mode,
        pending_action: null,
        productivity_flow: null,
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
    getMenuSelection(message) ??
    (state.interaction_mode === "navigation"
      ? parseMenuActionSelection(text, state.current_menu)
      : undefined);

  if (menuSelection?.startsWith("section_")) {
    const section = menuSelection.slice("section_".length) as MenuSection;
    await saveConversationState(conversationKey, {
      interaction_mode: "navigation",
      current_menu: section,
      pending_action: null,
      productivity_flow: null,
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
    const capabilities = await getFeatureCapabilities(userJid);
    if (!isFeatureUsable("chat", capabilities)) {
      await sendReply(socket, chatId, isGroup, message, "A conversa com IA está indisponível neste momento. Usa !menu para continuar.");
      return;
    }
    await saveConversationState(conversationKey, {
      interaction_mode: "chat",
      current_menu: null,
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
    const capabilities = await getFeatureCapabilities(userJid);
    if (!isFeatureUsable("chat", capabilities)) {
      await sendReply(socket, chatId, isGroup, message, "A conversa com IA está indisponível neste momento. Usa !menu para continuar.");
      return;
    }
    await saveConversationState(conversationKey, {
      interaction_mode: "chat",
      current_menu: null,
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
  if (menuSelection === "profile") {
    await sendReply(socket, chatId, isGroup, message, await renderPersonalProfile(profile));
    return;
  }
  if (menuSelection === "status") {
    await sendReply(socket, chatId, isGroup, message, await getSystemStatus());
    return;
  }
  if (menuSelection === "ping") {
    await sendReply(socket, chatId, isGroup, message, getPingResult(process.hrtime.bigint()));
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

  const directFeatureCommands: Record<string, Exclude<PendingAction, null>> = {
    "!transcrever": "transcribe_audio",
    "!audio": "transcribe_audio",
    "!sticker": "create_sticker",
    "!video": "download_video",
  };
  const directTaskEdit = text && /^!editar-tarefa\b/i.test(text.trim()) ? parseTaskRequest(text) : undefined;
  const directReminderEdit = text && /^!editar-lembrete\b/i.test(text.trim()) ? parseReminderEditRequest(text) : undefined;
  const directTaskCommand = Boolean(text && /^!(?:tarefa|tarefas|task|tasks|editar-tarefa|edit-task|concluir|complete|apagar-tarefa|cancelar-tarefa|cancel-task)(?:\s|$)/i.test(text.trim()));
  const directReminderCommand = Boolean(text && /^!(?:lembrete|lembretes|editar-lembrete|edit-reminder|cancelar-lembrete)(?:\s|$)/i.test(text.trim()));
  const directVideoPayload = text?.trim().match(/^!video\s+(.+)$/i)?.[1];
  const directAction = directVideoPayload
    ? "download_video"
    : directTaskEdit
      ? "tasks"
      : directReminderEdit
        ? "reminders"
        : directTaskCommand
          ? "tasks"
          : directReminderCommand
            ? "reminders"
    : normalizedText ? directFeatureCommands[normalizedText] : undefined;
  const featureActions: Partial<Record<MenuAction, Exclude<PendingAction, null>>> = {
    summarize_text: "summarize_text",
    summarize_conversation: "summarize_conversation",
    translate: "translate",
    web_search: "web_search",
    programming: "programming",
    transcribe_audio: "transcribe_audio",
    create_sticker: "create_sticker",
    download_video: "download_video",
    calculator: "calculator",
    tasks: "tasks",
    reminders: "reminders",
  };
  const selectedFeature: Exclude<PendingAction, null> | undefined =
    directAction ?? (menuSelection ? featureActions[menuSelection] : undefined);
  if (selectedFeature) {
    const capabilities = await getFeatureCapabilities(userJid);
    if (!isFeatureUsable(selectedFeature, capabilities)) {
      await sendReply(socket, chatId, isGroup, message, "Esta funcionalidade está indisponível neste momento.");
      return;
    }
    await saveConversationState(conversationKey, {
      interaction_mode: "feature",
      current_menu: null,
      pending_action: selectedFeature,
      productivity_flow: null,
    });
    const selectedMediaIsAlreadyPresent =
      (selectedFeature === "download_video" && Boolean(directVideoPayload)) ||
      (selectedFeature === "create_sticker" && Boolean(content?.imageMessage)) ||
      (selectedFeature === "transcribe_audio" && Boolean(content?.audioMessage)) ||
      selectedFeature === "tasks" || selectedFeature === "reminders";
    if (selectedMediaIsAlreadyPresent) {
      await handleActiveFeature(selectedFeature, {
        socket,
        chatId,
        userJid,
        isGroup,
        message,
        text: directVideoPayload ?? text,
        conversationKey,
        sendReply: (replyText) => sendReply(socket, chatId, isGroup, message, replyText),
      });
      return;
    }
    if (directTaskEdit || directReminderEdit) {
      await handleActiveFeature(selectedFeature, {
        socket,
        chatId,
        userJid,
        isGroup,
        message,
        text,
        conversationKey,
        sendReply: (replyText) => sendReply(socket, chatId, isGroup, message, replyText),
      });
      return;
    }
    const prompts: Record<Exclude<PendingAction, null>, string> = {
      calculator: "Calculadora activa. Envia uma expressão matemática. Exemplo: 3 + 4.",
      tasks: "Gestão de tarefas activa. Podes criar, listar, concluir, cancelar ou editar: !editar-tarefa <ID> | nova descrição.",
      reminders: "Lembretes activos. Cria/lista/cancela ou edita: !editar-lembrete <ID> | amanhã às 10h de nova descrição.",
      translate: "Tradução activa. Envia o texto e o idioma de destino.",
      summarize_text: "Resumo activo. Envia o texto que queres resumir.",
      summarize_conversation: "Vou resumir o contexto da conversa com IA que está guardado.",
      web_search: "Pesquisa activa. Escreve a tua pesquisa.",
      programming: "Assistente de programação activo. Envia a dúvida ou erro de programação.",
      transcribe_audio: "Transcrição activa. Envia uma nota de voz.",
      create_sticker: "Figurinha activa. Envia uma imagem.",
      download_video: "Download activo. Envia um link HTTPS público suportado.",
    };
    await sendReply(socket, chatId, isGroup, message, prompts[selectedFeature]);
    if (selectedFeature === "summarize_conversation") {
      try {
        await sendReply(socket, chatId, isGroup, message, await summarizeConversationWithAI(conversationKey));
        await recordUsage(userJid, "summarize_conversation");
      } catch (error) {
        await sendReply(socket, chatId, isGroup, message, error instanceof Error ? error.message : "Não consegui resumir a conversa guardada.");
      } finally {
        await saveConversationState(conversationKey, { interaction_mode: "navigation", current_menu: null, pending_action: null });
      }
    }
    return;
  }

  if (state.interaction_mode === "feature") {
    if (!state.pending_action) {
      await saveConversationState(conversationKey, {
        interaction_mode: "navigation",
        current_menu: null,
        pending_action: null,
      });
      await sendMainMenu(socket, chatId, isGroup, message, greetingName, userJid);
      return;
    }
    const capabilities = await getFeatureCapabilities(userJid);
    if (!isFeatureUsable(state.pending_action, capabilities)) {
      await saveConversationState(conversationKey, { interaction_mode: "navigation", current_menu: null, pending_action: null });
      await sendReply(socket, chatId, isGroup, message, "Esta funcionalidade está indisponível neste momento. Usa !menu para escolher outra opção.");
      return;
    }
    await handleActiveFeature(state.pending_action, {
      socket,
      chatId,
      userJid,
      isGroup,
      message,
      text,
      conversationKey,
      sendReply: (replyText) => sendReply(socket, chatId, isGroup, message, replyText),
    });
    return;
  }

  const explicitFeatureCommand = Boolean(
    normalizedText && /^(?:!sticker|!video(?:\s|$)|!resumir(?:-conversa)?(?:\s|$)|!traduzir(?:\s|$)|!pesquisar(?:\s|$)|!search(?:\s|$)|!tarefa(?:s)?(?:\s|$)|!task(?:s)?(?:\s|$)|!concluir(?:\s|$)|!complete(?:\s|$)|!apagar-tarefa(?:\s|$)|!cancelar-tarefa(?:\s|$)|!cancel-task(?:\s|$)|!editar-tarefa(?:\s|$)|!lembrete(?:s)?(?:\s|$)|!cancelar-lembrete(?:\s|$)|!editar-lembrete(?:\s|$)|!calcular(?:\s|$))/.test(normalizedText),
  );
  if (state.interaction_mode === "navigation" && !explicitFeatureCommand) {
    if (state.current_menu) {
      await sendReply(socket, chatId, isGroup, message, "Não reconheci uma opção desse submenu. Escolhe um dos números apresentados ou usa !menu.");
      await sendSubmenu(socket, chatId, isGroup, message, userJid, state.current_menu);
    } else {
      await sendMainMenu(socket, chatId, isGroup, message, greetingName, userJid);
    }
    return;
  }

  const identityReply = getIdentityQuestionReply(text, greetingName || null);
  if (identityReply && state.interaction_mode === "chat") {
    await sendReply(socket, chatId, isGroup, message, identityReply);
    return;
  }

  if (state.interaction_mode === "chat") {
    if (!text) return;
    const capabilities = await getFeatureCapabilities(userJid);
    if (!isFeatureUsable("chat", capabilities)) {
      await saveConversationState(conversationKey, { interaction_mode: "navigation", current_menu: null, pending_action: null, clearGeminiHistory: true });
      await sendReply(socket, chatId, isGroup, message, "A conversa com IA está indisponível neste momento. Voltei ao menu.");
      return;
    }
    await socket.sendPresenceUpdate("composing", chatId).catch(() => undefined);
    try {
      const reply = await chatWithAI(text, conversationKey, ownerAuthenticated);
      await recordUsage(userJid, "chat");
      await sendReply(socket, chatId, isGroup, message, reply);
    } catch (error) {
      await recordUsageResult(userJid, "chat", "failed", { errorCode: error instanceof Error ? error.name : "unknown" });
      console.error("Gemini conversation request failed.", error instanceof Error ? error.message : "Unknown error.");
      await sendReply(socket, chatId, isGroup, message, "A IA está indisponível neste momento. Tenta novamente mais tarde.");
    } finally {
      await socket.sendPresenceUpdate("paused", chatId).catch(() => undefined);
    }
    return;
  }

  if (!text) return;
  if (/^(?:!resumir-conversa|resume(?:-me)?\s+(?:a\s+)?(?:esta\s+|nossa\s+)?conversa|faz\s+um\s+resumo\s+(?:da\s+)?conversa)$/i.test(text.trim())) {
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
  const searchQuery = getWebSearchQuery(text);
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
  const aiTask = getRequestedAiTask(text);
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
    "Não reconheci uma acção disponível. Usa !menu para voltar à navegação.",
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
  recordWhatsAppMessage("received");
  if (profile) void recordMessageActivity(userJid, "received");
  if (!isConfiguredOwner(userJid)) {
    try {
      if (await isUserBlocked(userJid)) {
        await sendReply(socket, chatId, isGroup, message, "O acesso a este bot está bloqueado. Contacta o suporte se acreditas que isto foi um erro.");
        return;
      }
    } catch {
      if (await getOwnerPanelStorageStatus() === "available") {
        await sendReply(socket, chatId, isGroup, message, "Não consegui validar o teu acesso agora. Tenta novamente dentro de alguns instantes.");
        return;
      }
    }
  }
  if (isOwnerCommand(text)) {
    try {
      await sendReply(socket, chatId, isGroup, message, await runOwnerCommand(userJid, text ?? ""));
    } catch (error) {
      const messageText = error instanceof Error && error.message === "Sem autorização para executar este comando."
        ? error.message
        : "Não foi possível concluir a operação administrativa. Verifica o estado dos dados e tenta novamente.";
      await sendReply(socket, chatId, isGroup, message, messageText);
    }
    return;
  }
  const readyProfile = profile?.onboarding_state === "ready" && Boolean(profile.display_name);
  if (!readyProfile) {
    const globalCommand = parseGlobalCommand(text);
    const requestedSection = parseMenuCommand(text);
    const name = profile?.display_name ?? "";

    if (globalCommand === "menu") {
      const conversationKey = getConversationKey(chatId, userJid);
      await saveConversationState(conversationKey, {
        interaction_mode: "navigation",
        current_menu: null,
        pending_action: null,
      });
      await sendMainMenu(socket, chatId, isGroup, message, name, userJid);
      return;
    }
    if (requestedSection) {
      const conversationKey = getConversationKey(chatId, userJid);
      await saveConversationState(conversationKey, {
        interaction_mode: "navigation",
        current_menu: requestedSection,
        pending_action: null,
      });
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
          current_menu: globalCommand === "exit" || state.interaction_mode === "feature"
            ? null
            : state.current_menu,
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
    void recordMessageActivity(userJid, "received", true);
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
