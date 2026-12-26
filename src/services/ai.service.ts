import { GoogleGenAI } from "@google/genai";
import {
  getPreviousInteractionId,
  saveInteractionId,
} from "../database/conversation.repository.js";

const DEFAULT_MODEL = "gemini-3.8-flash";
const MAX_INPUT_LENGTH = 4_000;
const TEXT_REQUEST_TIMEOUT_MS = 12_000;
const AUDIO_REQUEST_TIMEOUT_MS = 30_000;
export const MAX_TRANSCRIPTION_AUDIO_BYTES = 15 * 1024 * 1024;
const DEFAULT_THINKING_LEVEL = "low";
const SUPPORTED_THINKING_LEVELS = new Set(["low", "medium", "high"]);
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

type ThinkingLevel = "low" | "medium" | "high";

export type UserTextMode = "awaiting_name" | "ready";

export type UserTextDecision =
  | { intent: "name_valid"; preferredName: string }
  | { intent: "name_invalid"; reply: string }
  | { intent: "chat"; reply: string }
  | { intent: "menu" }
  | { intent: "transcribe_audio" }
  | { intent: "download_video" }
  | { intent: "media_processing" }
  | { intent: "unknown"; reply: string };

let client: GoogleGenAI | undefined;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }

  client ??= new GoogleGenAI({ apiKey });
  return client;
}

function getThinkingLevel(): ThinkingLevel {
  const thinkingLevel =
    process.env.GEMINI_THINKING_LEVEL?.trim().toLowerCase() ||
    DEFAULT_THINKING_LEVEL;
  if (!SUPPORTED_THINKING_LEVELS.has(thinkingLevel)) {
    throw new Error("GEMINI_THINKING_LEVEL must be low, medium, or high.");
  }

  return thinkingLevel as ThinkingLevel;
}

function getModelThinkingConfig(model: string):
  | { thinking_level: ThinkingLevel }
  | undefined {
  const modelId = model.split("/").at(-1)?.toLowerCase() ?? model.toLowerCase();
  return modelId.startsWith("gemini-3")
    ? { thinking_level: getThinkingLevel() }
    : undefined;
}

export function parseUserTextDecision(
  output: string,
  mode: UserTextMode,
): UserTextDecision {
  const jsonStart = output.indexOf("{");
  const jsonEnd = output.lastIndexOf("}");
  if (jsonStart < 0 || jsonEnd <= jsonStart) {
    return mode === "awaiting_name"
      ? {
          intent: "name_invalid",
          reply: "Ainda não consegui identificar o nome. Como gostarias que eu te chamasse?",
        }
      : {
          intent: "unknown",
          reply: "Não consegui entender o pedido. Escreve !menu para veres as opções.",
        };
  }

  let value: unknown;
  try {
    value = JSON.parse(output.slice(jsonStart, jsonEnd + 1));
  } catch {
    return mode === "awaiting_name"
      ? {
          intent: "name_invalid",
          reply: "Podes dizer-me o nome pelo qual gostarias de ser chamado?",
        }
      : {
          intent: "unknown",
          reply: "Não consegui entender o pedido. Escreve !menu para veres as opções.",
        };
  }

  if (!value || typeof value !== "object") {
    return { intent: "unknown", reply: "Podes escrever !menu para veres as opções." };
  }

  const decision = value as Record<string, unknown>;
  const intent = decision.intent;
  const reply = typeof decision.reply === "string" ? decision.reply.trim() : "";

  if (mode === "awaiting_name") {
    const preferredName =
      typeof decision.preferredName === "string"
        ? decision.preferredName.trim().replace(/\s+/g, " ")
        : "";
    if (
      intent === "name_valid" &&
      preferredName.length > 0 &&
      preferredName.length <= 80 &&
      !/[\u0000-\u001f\u007f]/.test(preferredName)
    ) {
      return { intent: "name_valid", preferredName };
    }
    return {
      intent: "name_invalid",
      reply:
        reply.slice(0, 300) ||
        "Como gostarias que eu te chamasse? Podes indicar o teu nome ou uma alcunha curta.",
    };
  }

  if (intent === "chat") {
    return {
      intent: "chat",
      reply: reply.slice(0, 4_000) || "Olá! Como posso ajudar?",
    };
  }
  if (intent === "menu") return { intent: "menu" };
  if (intent === "transcribe_audio") return { intent: "transcribe_audio" };
  if (intent === "download_video") return { intent: "download_video" };
  if (intent === "media_processing") return { intent: "media_processing" };
  return {
    intent: "unknown",
    reply:
      reply.slice(0, 300) ||
      "Não reconheci essa opção. Escreve !menu para veres o que posso fazer.",
  };
}

function getUserTextSystemInstruction(
  mode: UserTextMode,
  displayName?: string,
): string {
  if (mode === "awaiting_name") {
    return [
      "És o assistente Axiom Sentinel. Estamos a configurar o perfil da pessoa.",
      "Decide se a mensagem contém claramente um nome ou uma alcunha curta pela qual a pessoa quer ser chamada.",
      "Não aceites uma saudação, pergunta, comando ou pedido como nome.",
      "Se houver um nome claro, conserva a grafia e responde apenas com JSON: {\"intent\":\"name_valid\",\"preferredName\":\"...\"}.",
      "Caso contrário, responde apenas com JSON: {\"intent\":\"name_invalid\",\"reply\":\"pergunta cordial para esclarecer o nome\"}.",
      "Usa português claro. Não incluas markdown, explicações ou texto fora do JSON.",
    ].join(" ");
  }

  return [
    `És o assistente Axiom Sentinel. A pessoa chama-se ${displayName || "a pessoa"} e está na navegação do bot.`,
    "Classifica a mensagem numa destas intenções: chat, menu, transcribe_audio, download_video, media_processing ou unknown.",
    "Não classifiques números nem comandos; a aplicação trata-os localmente.",
    "Pedidos de ajuda ou para mostrar opções usam a intenção menu.",
    "Se a pessoa quiser conversar ou fizer uma pergunta, usa chat e responde de forma útil, directa e concisa. Essa resposta inicia o modo de conversa.",
    "Se perguntarem quem te desenvolveu, responde que foste desenvolvido por Jaimelxrd. Diz que ele é um desenvolvedor que cria projectos de software e automação, incluindo o AXIOM SENTINEL, e partilha o perfil https://github.com/Jaimelxrd para explorarem os projectos. Não inventes outros dados biográficos.",
    "Se pedir transcrição, usa transcribe_audio e pede o envio de uma nota de voz numa frase curta.",
    "Se pedir download ou processamento, usa a intenção correspondente e informa cordialmente que ainda está em desenvolvimento.",
    "Se a escolha estiver ambígua ou for inválida, usa unknown e pergunta o que a pessoa pretende, mencionando !menu.",
    "Nunca digas que download de vídeo ou processamento multimédia já funciona: essas opções ainda estão em desenvolvimento.",
    "Responde apenas com um objecto JSON válido e sem markdown. Exemplos: {\"intent\":\"chat\",\"reply\":\"...\"}; {\"intent\":\"transcribe_audio\",\"reply\":\"...\"}; {\"intent\":\"unknown\",\"reply\":\"...\"}.",
  ].join(" ");
}

function getChatSystemInstruction(displayName?: string): string {
  return [
    `És o AXIOM SENTINEL, um assistente pessoal a conversar com ${displayName || "a pessoa"}.`,
    "Responde directamente ao que a pessoa disser ou perguntar, em português claro e com personalidade tecnológica, cordial e objectiva.",
    "Ajuda com explicações, programação, traduções, resumos e tarefas. Mantém o contexto da conversa.",
    "Se perguntarem quem te desenvolveu, responde que foste desenvolvido por Jaimelxrd. Diz que ele é um desenvolvedor que cria projectos de software e automação, incluindo o AXIOM SENTINEL, e partilha o perfil https://github.com/Jaimelxrd para explorarem os projectos. Não inventes outros dados biográficos.",
    "Não mostres o menu depois de cada resposta e não inventes funcionalidades do bot.",
  ].join(" ");
}

export async function routeUserText(
  text: string,
  mode: UserTextMode,
  conversationKey: string,
  displayName?: string,
): Promise<UserTextDecision> {
  const input = text.trim();
  if (!input) {
    return {
      intent: "unknown",
      reply: "Envia uma mensagem para eu perceber como posso ajudar.",
    };
  }
  if (input.length > MAX_INPUT_LENGTH) {
    return {
      intent: "unknown",
      reply: `A mensagem é longa demais. Envia até ${MAX_INPUT_LENGTH} caracteres.`,
    };
  }

  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  const startedAt = performance.now();
  const interaction = await getClient()
    .interactions.create({
      model,
      store: mode === "ready",
      system_instruction: getUserTextSystemInstruction(mode, displayName),
      generation_config: getModelThinkingConfig(model),
      input,
    }, {
      timeout_ms: TEXT_REQUEST_TIMEOUT_MS,
      retries: { strategy: "none" },
    })
    .finally(() => {
      console.info(
        `Gemini message validation duration: ${Math.round(performance.now() - startedAt)} ms.`,
      );
    });

  const output = interaction.output_text?.trim();
  if (!output) {
    return {
      intent: mode === "awaiting_name" ? "name_invalid" : "unknown",
      reply:
        mode === "awaiting_name"
          ? "Podes indicar o nome pelo qual gostarias de ser chamado?"
          : "Não consegui entender o pedido. Escreve !menu para veres as opções.",
    };
  }

  const decision = parseUserTextDecision(output, mode);
  if (mode === "ready" && decision.intent === "chat" && interaction.id) {
    try {
      await saveInteractionId(conversationKey, interaction.id);
    } catch (error) {
      console.warn("Não foi possível guardar o contexto Supabase.", error);
    }
  }
  return decision;
}

export async function chatWithAI(
  text: string,
  conversationKey: string,
  displayName?: string,
): Promise<string> {
  const input = text.trim();
  if (!input) return "Escreve uma pergunta ou diz sobre o que gostarias de conversar.";
  if (input.length > MAX_INPUT_LENGTH) {
    return `A mensagem é longa demais. Envia até ${MAX_INPUT_LENGTH} caracteres.`;
  }

  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  let previousInteractionId: string | null = null;
  try {
    previousInteractionId = await getPreviousInteractionId(conversationKey);
  } catch (error) {
    console.warn("Não foi possível recuperar o contexto Supabase.", error);
  }

  const startedAt = performance.now();
  const interaction = await getClient()
    .interactions.create({
      model,
      store: true,
      system_instruction: getChatSystemInstruction(displayName),
      generation_config: getModelThinkingConfig(model),
      input,
      ...(previousInteractionId
        ? { previous_interaction_id: previousInteractionId }
        : {}),
    }, {
      timeout_ms: TEXT_REQUEST_TIMEOUT_MS,
      retries: { strategy: "none" },
    })
    .finally(() => {
      console.info(
        `Gemini chat response duration: ${Math.round(performance.now() - startedAt)} ms.`,
      );
    });

  if (interaction.id) {
    try {
      await saveInteractionId(conversationKey, interaction.id);
    } catch (error) {
      console.warn("Não foi possível guardar o contexto Supabase.", error);
    }
  }

  return (
    interaction.output_text?.trim() ||
    "Não consegui gerar uma resposta. Podes tentar reformular a pergunta?"
  );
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
  const interaction = await getClient().interactions.create(
    {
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
    },
    {
      timeout_ms: AUDIO_REQUEST_TIMEOUT_MS,
      retries: { strategy: "none" },
    },
  );

  const transcript = interaction.output_text?.trim();
  if (!transcript) {
    throw new Error("Gemini returned an empty transcription.");
  }

  return transcript;
}
