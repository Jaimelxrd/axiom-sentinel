import {
  downloadMediaMessage,
  normalizeMessageContent,
  type WASocket,
  type WAMessage,
} from "@whiskeysockets/baileys";
import { getCommandResponse } from "../commands/command.handler.js";
import {
  generateAIResponse,
  getSupportedAudioMimeType,
  MAX_TRANSCRIPTION_AUDIO_BYTES,
  transcribeAudio,
} from "../services/ai.service.js";

const MAX_REMEMBERED_MESSAGES = 5_000;
const processedMessageIds = new Set<string>();

class AudioSizeLimitError extends Error {}

function getTextContent(message: WAMessage): string | undefined {
  const content = normalizeMessageContent(message.message);
  const text = content?.conversation ?? content?.extendedTextMessage?.text;
  return text?.trim() || undefined;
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

async function getAudioResponse(
  socket: WASocket,
  message: WAMessage,
): Promise<string> {
  const audio = normalizeMessageContent(message.message)?.audioMessage;
  const mimeType = getSupportedAudioMimeType(audio?.mimetype);
  if (!audio || !mimeType) {
    return "Esse formato de áudio não é suportado.";
  }
  if (
    audio.fileLength !== undefined &&
    Number(audio.fileLength) > MAX_TRANSCRIPTION_AUDIO_BYTES
  ) {
    return "O áudio excede o limite de tamanho permitido.";
  }

  const audioBuffer = await downloadAudioWithinLimit(socket, message);
  return transcribeAudio(audioBuffer, mimeType);
}

function rememberMessage(messageId: string): void {
  processedMessageIds.add(messageId);

  if (processedMessageIds.size > MAX_REMEMBERED_MESSAGES) {
    const oldestMessageId = processedMessageIds.values().next().value;
    if (oldestMessageId) {
      processedMessageIds.delete(oldestMessageId);
    }
  }
}

export async function handleIncomingMessages(
  socket: WASocket,
  messages: WAMessage[],
): Promise<void> {
  for (const message of messages) {
    const chatId = message.key.remoteJid;
    const messageId = message.key.id;

    if (message.key.fromMe || !chatId || !messageId) {
      continue;
    }

    const text = getTextContent(message);
    const audio = normalizeMessageContent(message.message)?.audioMessage;
    if (!text && !audio) {
      continue;
    }

    const uniqueId = `${chatId}:${messageId}`;
    if (processedMessageIds.has(uniqueId)) {
      continue;
    }

    rememberMessage(uniqueId);
    const senderId = message.key.participant ?? chatId;
    if (audio) {
      console.log(`Mensagem de áudio recebida de ${senderId}.`);
      let responseText: string;
      try {
        responseText = await getAudioResponse(socket, message);
      } catch (error) {
        responseText =
          error instanceof AudioSizeLimitError
            ? "O áudio excede o limite de tamanho permitido."
            : "Não consegui transcrever esse áudio. Tenta novamente.";
        console.error(
          "Falha ao processar áudio recebido.",
          error instanceof Error ? error.message : "Erro desconhecido.",
        );
      }
      try {
        await socket.sendMessage(chatId, { text: responseText });
      } catch (error) {
        processedMessageIds.delete(uniqueId);
        console.error("Não foi possível responder à mensagem.", error);
      }
      continue;
    }
    if (!text) {
      continue;
    }
    console.log(`Mensagem de texto recebida de ${senderId}.`);
    let responseText = getCommandResponse(text);
    if (!responseText) {
      try {
        responseText = await generateAIResponse(text, chatId);
      } catch (error) {
        console.error("Falha ao gerar resposta com Gemini.", error);
        responseText =
          "Não consegui responder agora. Tenta novamente daqui a pouco.";
      }
    }

    try {
      await socket.sendMessage(chatId, {
        text: responseText,
      });
    } catch (error) {
      processedMessageIds.delete(uniqueId);
      console.error("Não foi possível responder à mensagem.", error);
    }
  }
}
