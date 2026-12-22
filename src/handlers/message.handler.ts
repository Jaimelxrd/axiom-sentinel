import {
  normalizeMessageContent,
  type WASocket,
  type WAMessage,
} from "@whiskeysockets/baileys";
import { getCommandResponse } from "../commands/command.handler.js";
import { generateAIResponse } from "../services/ai.service.js";

const MAX_REMEMBERED_MESSAGES = 5_000;
const processedMessageIds = new Set<string>();

function getTextContent(message: WAMessage): string | undefined {
  const content = normalizeMessageContent(message.message);
  const text = content?.conversation ?? content?.extendedTextMessage?.text;
  return text?.trim() || undefined;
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
    if (!text) {
      continue;
    }

    const uniqueId = `${chatId}:${messageId}`;
    if (processedMessageIds.has(uniqueId)) {
      continue;
    }

    rememberMessage(uniqueId);
    const senderId = message.key.participant ?? chatId;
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
