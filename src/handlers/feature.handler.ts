import {
  downloadMediaMessage,
  normalizeMessageContent,
  type WASocket,
  type WAMessage,
} from "@whiskeysockets/baileys";
import type { PendingAction } from "../database/conversation.repository.js";
import {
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
import { createSticker } from "../services/sticker.service.js";
import { downloadPublicVideo } from "../services/video-download.service.js";
import { recordWhatsAppMessage } from "../services/system.service.js";
import { continueProductivityFlow } from "../services/productivity-flow.service.js";
import { safeErrorMessage } from "../services/error-handler.service.js";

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
    await sendReply(safeErrorMessage(error, { context: "video-download", fallback: "Não foi possível descarregar este vídeo neste momento. Tenta novamente mais tarde." }));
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
    await sendReply(safeErrorMessage(error, { context: "sticker-creation", fallback: "Não consegui processar esta imagem. Envia outra imagem num formato suportado." }));
  }
}

async function handleTasksFeature(context: ActiveFeatureContext): Promise<void> {
  await continueProductivityFlow(context.conversationKey, context.userJid, "tasks", context.text,
    (reply) => context.sendReply(reply));
}

async function handleRemindersFeature(context: ActiveFeatureContext): Promise<void> {
  await continueProductivityFlow(context.conversationKey, context.userJid, "reminders", context.text,
    (reply) => context.sendReply(reply));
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
    await context.sendReply(safeErrorMessage(error, { context: `ai-${task}`, fallback: "Não foi possível processar o teu pedido neste momento. Tenta novamente dentro de instantes." }));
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
    await sendReply(safeErrorMessage(error, { context: "web-search", fallback: "Esta funcionalidade está temporariamente indisponível. Tenta novamente mais tarde." }));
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
    await context.sendReply(safeErrorMessage(error, { context: "conversation-summary", fallback: "Não consegui resumir a conversa guardada neste momento." }));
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

