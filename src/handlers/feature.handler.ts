import {
  downloadMediaMessage,
  normalizeMessageContent,
  type WASocket,
  type WAMessage,
} from "@whiskeysockets/baileys";
import type { PendingAction } from "../database/conversation.repository.js";
import {
  cancelReminder,
  listReminders,
  recordUsage,
  recordUsageResult,
  recordMessageActivity,
} from "../database/productivity.repository.js";
import { calculateRequest } from "../services/calculator.service.js";
import {
  runAiTask,
  searchWeb,
  summarizeConversationWithAI,
  transcribeAudio,
  getSupportedAudioMimeType,
  MAX_TRANSCRIPTION_AUDIO_BYTES,
} from "../services/ai.service.js";
import { createReminderFromText, parseReminderEditRequest, updateReminderFromText } from "../services/reminder.service.js";
import { createSticker } from "../services/sticker.service.js";
import { downloadPublicVideo } from "../services/video-download.service.js";
import { handleTaskRequest, parseTaskRequest } from "../services/task.service.js";
import { recordWhatsAppMessage } from "../services/system.service.js";

class AudioSizeLimitError extends Error {}

export interface ActiveFeatureContext {
  socket: WASocket;
  chatId: string;
  userJid: string;
  isGroup: boolean;
  message: WAMessage;
  text: string | undefined;
  conversationKey: string;
  sendReply: (text: string) => Promise<void>;
}

async function handleCalculatorFeature({ text, userJid, sendReply }: ActiveFeatureContext): Promise<void> {
  const result = text ? calculateRequest(text) : undefined;
  if (!result) {
    await sendReply("Entrada inválida para a calculadora. Envia uma expressão matemática, por exemplo: 3 + 4. Usa !menu para sair.");
    return;
  }
  await recordUsage(userJid, "calculator");
  await sendReply(result);
}

async function handleVideoFeature(context: ActiveFeatureContext): Promise<void> {
  const { socket, chatId, isGroup, message, text, sendReply } = context;
  const url = text?.trim();
  if (!url || !/^https:\/\//i.test(url)) {
    await sendReply("Entrada inválida para o download. Envia um link HTTPS público de uma plataforma suportada. Usa !menu para sair.");
    return;
  }
  try {
    await socket.sendPresenceUpdate("composing", chatId).catch(() => undefined);
    const video = await downloadPublicVideo(url);
    await socket.sendMessage(chatId, {
      video: video.buffer,
      mimetype: "video/mp4",
      caption: "◈ AXIOM SENTINEL · vídeo preparado",
    }, isGroup ? { quoted: message } : undefined);
    recordWhatsAppMessage("sent");
    void recordMessageActivity(context.userJid, "sent");
    await recordUsage(context.userJid, "download_video");
  } catch (error) {
    await recordUsageResult(context.userJid, "download_video", "failed", { errorCode: error instanceof Error ? error.name : "unknown" });
    await sendReply(error instanceof Error ? `Não consegui descarregar esse vídeo: ${error.message}` : "Não consegui descarregar esse vídeo.");
  } finally {
    await socket.sendPresenceUpdate("paused", chatId).catch(() => undefined);
  }
}

async function downloadAudioWithinLimit(socket: WASocket, message: WAMessage): Promise<Buffer> {
  const stream = await downloadMediaMessage(message, "stream", {}, {
    logger: socket.logger,
    reuploadRequest: socket.updateMediaMessage,
  });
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

async function transcribeIncomingAudio(socket: WASocket, message: WAMessage): Promise<string> {
  const audio = normalizeMessageContent(message.message)?.audioMessage;
  const mimeType = getSupportedAudioMimeType(audio?.mimetype);
  if (!audio || !mimeType) return "Esse formato de áudio ainda não é suportado.";
  if (audio.fileLength !== undefined && Number(audio.fileLength) > MAX_TRANSCRIPTION_AUDIO_BYTES) {
    throw new AudioSizeLimitError("Audio file exceeds the supported size limit.");
  }
  return transcribeAudio(await downloadAudioWithinLimit(socket, message), mimeType);
}

async function handleTranscriptionFeature(context: ActiveFeatureContext): Promise<void> {
  const { message, socket, sendReply, userJid } = context;
  if (!normalizeMessageContent(message.message)?.audioMessage) {
    await sendReply("Entrada inválida para transcrição. Ainda aguardo uma nota de voz. Usa !menu para sair.");
    return;
  }
  try {
    await sendReply(await transcribeIncomingAudio(socket, message));
    await recordUsage(userJid, "transcribe_audio");
  } catch (error) {
    await recordUsageResult(userJid, "transcribe_audio", "failed", { errorCode: error instanceof Error ? error.name : "unknown" });
    await sendReply(error instanceof AudioSizeLimitError
      ? "O áudio excede o limite de tamanho permitido. Envia uma nota de voz menor."
      : "Não consegui transcrever esse áudio. Envia outra nota de voz compatível.");
  }
}

async function handleStickerFeature(context: ActiveFeatureContext): Promise<void> {
  const { socket, chatId, isGroup, message, userJid, sendReply } = context;
  if (!normalizeMessageContent(message.message)?.imageMessage) {
    await sendReply("Entrada inválida para figurinha. Envia uma imagem. Usa !menu para sair.");
    return;
  }
  try {
    const image = Buffer.from(await downloadMediaMessage(message, "buffer", {}, {
      logger: socket.logger,
      reuploadRequest: socket.updateMediaMessage,
    }));
    const sticker = await createSticker(image);
    await socket.sendMessage(chatId, { sticker }, isGroup ? { quoted: message } : undefined);
    recordWhatsAppMessage("sent");
    void recordMessageActivity(userJid, "sent");
    await recordUsage(userJid, "create_sticker");
  } catch (error) {
    await recordUsageResult(userJid, "create_sticker", "failed", { errorCode: error instanceof Error ? error.name : "unknown" });
    await sendReply(error instanceof Error ? error.message : "Não consegui criar uma figurinha com esta imagem.");
  }
}

async function handleTasksFeature(context: ActiveFeatureContext): Promise<void> {
  const { text, userJid, sendReply } = context;
  const request = text ? parseTaskRequest(text) : undefined;
  if (!request) {
    await sendReply("Entrada inválida para tarefas. Podes criar/listar/concluir/cancelar ou editar com !editar-tarefa <ID> | nova descrição. Usa !menu para sair.");
    return;
  }
  try {
    await sendReply(await handleTaskRequest(userJid, request));
    await recordUsage(userJid, "task");
  } catch (error) {
    await recordUsageResult(userJid, "task", "failed", { errorCode: error instanceof Error ? error.name : "unknown" });
    await sendReply(error instanceof Error ? error.message : "As tarefas estão indisponíveis neste momento.");
  }
}

async function handleRemindersFeature(context: ActiveFeatureContext): Promise<void> {
  const { text, userJid, sendReply } = context;
  if (!text) {
    await sendReply("Entrada inválida para lembretes. Envia o texto e o momento do lembrete. Usa !menu para sair.");
    return;
  }
  if (/^!lembretes$/i.test(text.trim())) {
    try {
      const reminders = await listReminders(userJid);
      await sendReply(reminders.length
        ? reminders.map((item) => `${new Date(item.remind_at).toLocaleString("pt-MZ", { timeZone: item.timezone })} · ${item.message}\nID: ${item.id}`).join("\n\n")
        : "Não tens lembretes pendentes.");
    } catch (error) {
      await sendReply(error instanceof Error ? error.message : "Lembretes indisponíveis.");
    }
    return;
  }
  const cancelId = text.trim().match(/^!cancelar-lembrete\s+([\da-f-]{36})$/i)?.[1];
  if (cancelId) {
    const cancelled = await cancelReminder(userJid, cancelId).catch(() => null);
    await sendReply(cancelled ? "Lembrete cancelado." : "Não encontrei esse lembrete pendente no teu perfil.");
    return;
  }
  const editRequest = parseReminderEditRequest(text);
  if (editRequest) {
    try {
      const updated = await updateReminderFromText(userJid, text);
      if (!updated) {
        await sendReply("Não encontrei um lembrete pendente com esse ID no teu perfil.");
        return;
      }
      await recordUsage(userJid, "create_reminder");
      await sendReply(`Lembrete actualizado para ${new Date(updated.remind_at).toLocaleString("pt-MZ", { timeZone: updated.timezone })}.\n${updated.message}\nID: ${updated.id}`);
    } catch (error) {
      await recordUsageResult(userJid, "create_reminder", "failed", { errorCode: error instanceof Error ? error.name : "unknown" });
      await sendReply(error instanceof Error ? error.message : "Não consegui actualizar o lembrete.");
    }
    return;
  }
  const reminder = await createReminderFromText(userJid, text).catch(() => undefined);
  if (!reminder) {
    await recordUsageResult(userJid, "create_reminder", "failed", { errorCode: "invalid_request" });
    await sendReply("Entrada inválida para lembretes. Exemplo: lembra-me amanhã às 9h de estudar Java; para editar: !editar-lembrete <ID> | amanhã às 10h de estudar. Usa !menu para sair.");
    return;
  }
  await recordUsage(userJid, "create_reminder");
  await sendReply(`Lembrete criado para ${new Date(reminder.remind_at).toLocaleString("pt-MZ", { timeZone: reminder.timezone })}.\n${reminder.message}\nID: ${reminder.id}`);
}

async function handleTextAIResult(
  context: ActiveFeatureContext,
  task: "translate" | "summarize" | "programming",
): Promise<void> {
  if (!context.text?.trim()) {
    const expected = task === "translate"
      ? "Envia o texto e o idioma para o qual queres traduzir."
      : task === "summarize"
        ? "Envia o texto que queres resumir."
        : "Envia a dúvida ou o erro de programação.";
    await context.sendReply(`Entrada inválida. ${expected} Usa !menu para sair.`);
    return;
  }
  try {
    await context.sendReply(await runAiTask(task, context.text));
    await recordUsage(context.userJid, task);
  } catch (error) {
    await recordUsageResult(context.userJid, task, "failed", { errorCode: error instanceof Error ? error.name : "unknown" });
    await context.sendReply(error instanceof Error ? error.message : "A funcionalidade de IA está indisponível neste momento.");
  }
}

async function handleSearchFeature(context: ActiveFeatureContext): Promise<void> {
  const { socket, chatId, text, sendReply, userJid } = context;
  if (!text?.trim()) {
    await sendReply("Entrada inválida para pesquisa. Envia os termos que queres pesquisar. Usa !menu para sair.");
    return;
  }
  try {
    await socket.sendPresenceUpdate("composing", chatId).catch(() => undefined);
    await sendReply(await searchWeb(text));
    await recordUsage(userJid, "web_search");
  } catch (error) {
    await recordUsageResult(userJid, "web_search", "failed", { errorCode: error instanceof Error ? error.name : "unknown" });
    await sendReply(error instanceof Error ? `A pesquisa falhou: ${error.message}` : "A pesquisa na internet está indisponível.");
  } finally {
    await socket.sendPresenceUpdate("paused", chatId).catch(() => undefined);
  }
}

async function handleConversationSummaryFeature(context: ActiveFeatureContext): Promise<void> {
  try {
    await context.sendReply(await summarizeConversationWithAI(context.conversationKey));
    await recordUsage(context.userJid, "summarize_conversation");
  } catch (error) {
    await recordUsageResult(context.userJid, "summarize_conversation", "failed", { errorCode: error instanceof Error ? error.name : "unknown" });
    await context.sendReply(error instanceof Error ? error.message : "Não consegui resumir a conversa guardada.");
  }
}

type ActiveFeature = Exclude<PendingAction, null>;
type ActiveFeatureHandler = (context: ActiveFeatureContext) => Promise<void>;

const ACTIVE_FEATURE_HANDLERS: Record<ActiveFeature, ActiveFeatureHandler> = {
  calculator: handleCalculatorFeature,
  download_video: handleVideoFeature,
  transcribe_audio: handleTranscriptionFeature,
  create_sticker: handleStickerFeature,
  tasks: handleTasksFeature,
  reminders: handleRemindersFeature,
  translate: (context) => handleTextAIResult(context, "translate"),
  summarize_text: (context) => handleTextAIResult(context, "summarize"),
  programming: (context) => handleTextAIResult(context, "programming"),
  web_search: handleSearchFeature,
  summarize_conversation: handleConversationSummaryFeature,
};

export async function handleActiveFeature(
  feature: ActiveFeature,
  context: ActiveFeatureContext,
): Promise<void> {
  await ACTIVE_FEATURE_HANDLERS[feature](context);
}

