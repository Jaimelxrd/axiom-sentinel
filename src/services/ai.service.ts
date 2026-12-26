import { GoogleGenAI } from "@google/genai";
import {
  getPreviousInteractionId,
  saveInteractionId,
} from "../database/conversation.repository.js";

const DEFAULT_MODEL = "gemini-3.8-flash";
const MAX_INPUT_LENGTH = 4_000;
export const MAX_TRANSCRIPTION_AUDIO_BYTES = 15 * 1024 * 1024;

const SUPPORTED_AUDIO_MIME_TYPES = new Set([
  "audio/aac",
  "audio/flac",
  "audio/m4a",
  "audio/mp3",
  "audio/mpeg",
  "audio/mp4",
  "audio/ogg",
  "audio/opus",
  "audio/wav",
  "audio/webm",
]);

let client: GoogleGenAI | undefined;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }

  client ??= new GoogleGenAI({ apiKey });
  return client;
}

export async function generateAIResponse(
  prompt: string,
  chatId?: string,
): Promise<string> {
  const input = prompt.trim();
  if (!input) {
    throw new Error("The Gemini prompt cannot be empty.");
  }
  if (input.length > MAX_INPUT_LENGTH) {
    throw new Error(`The Gemini prompt exceeds ${MAX_INPUT_LENGTH} characters.`);
  }

  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  let previousInteractionId: string | null = null;
  if (chatId) {
    try {
      previousInteractionId = await getPreviousInteractionId(chatId);
    } catch (error) {
      console.warn("Não foi possível recuperar o contexto Supabase.", error);
    }
  }

  const interaction = await getClient().interactions.create({
    model,
    input,
    ...(previousInteractionId
      ? { previous_interaction_id: previousInteractionId }
      : {}),
  });

  const response = interaction.output_text?.trim();
  if (!response) {
    throw new Error("Gemini returned an empty response.");
  }

  if (chatId && interaction.id) {
    try {
      await saveInteractionId(chatId, interaction.id);
    } catch (error) {
      console.warn("Não foi possível guardar o contexto Supabase.", error);
    }
  }

  return response;
}

export function getSupportedAudioMimeType(
  mimeType: string | null | undefined,
): string | undefined {
  const normalizedMimeType = mimeType?.split(";")[0]?.trim().toLowerCase();
  return normalizedMimeType && SUPPORTED_AUDIO_MIME_TYPES.has(normalizedMimeType)
    ? normalizedMimeType
    : undefined;
}

export async function transcribeAudio(
  audio: Buffer,
  mimeType: string,
): Promise<string> {
  if (audio.length === 0) {
    throw new Error("The audio payload cannot be empty.");
  }
  if (audio.length > MAX_TRANSCRIPTION_AUDIO_BYTES) {
    throw new Error("The audio payload exceeds the supported size limit.");
  }

  const supportedMimeType = getSupportedAudioMimeType(mimeType);
  if (!supportedMimeType) {
    throw new Error("The audio MIME type is not supported.");
  }

  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  const interaction = await getClient().interactions.create({
    model,
    store: false,
    input: [
      {
        type: "text",
        text: "Transcreve este áudio com exactidão. Responde apenas com as palavras faladas, preservando o idioma original.",
      },
      {
        type: "audio",
        data: audio.toString("base64"),
        mime_type: supportedMimeType,
      },
    ],
  });

  const transcript = interaction.output_text?.trim();
  if (!transcript) {
    throw new Error("Gemini returned an empty transcription.");
  }

  return transcript;
}
