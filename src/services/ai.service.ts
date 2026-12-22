import { GoogleGenAI } from "@google/genai";
import {
  getPreviousInteractionId,
  saveInteractionId,
} from "../database/conversation.repository.js";

const DEFAULT_MODEL = "gemini-3.8-flash";
const MAX_INPUT_LENGTH = 4_000;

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
