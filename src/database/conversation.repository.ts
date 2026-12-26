import { getSupabaseClient } from "./supabase.client.js";

interface ConversationRow {
  chat_id: string;
  gemini_interaction_id: string | null;
  interaction_mode: InteractionMode;
  pending_action: PendingAction;
  updated_at: string;
}

export type InteractionMode = "navigation" | "chat" | "feature";
export type PendingAction = "transcribe_audio" | "create_sticker" | "download_video" | "tools" | null;

export interface ConversationState {
  interaction_mode: InteractionMode;
  pending_action: PendingAction;
  gemini_interaction_id: string | null;
}

const memoryConversations = new Map<string, ConversationState>();

function getMemoryConversation(chatId: string): ConversationState {
  return (
    memoryConversations.get(chatId) ?? {
      interaction_mode: "navigation",
      pending_action: null,
      gemini_interaction_id: null,
    }
  );
}

async function saveConversationRow(
  chatId: string,
  state: ConversationState,
): Promise<void> {
  memoryConversations.set(chatId, state);
  const supabase = getSupabaseClient();
  if (!supabase) return;

  const { error } = await supabase.from("bot_conversations").upsert(
    {
      chat_id: chatId,
      gemini_interaction_id: state.gemini_interaction_id,
      interaction_mode: state.interaction_mode,
      pending_action: state.pending_action,
      updated_at: new Date().toISOString(),
    } satisfies ConversationRow,
    { onConflict: "chat_id" },
  );

  if (error) throw error;
}

export async function getConversationState(
  chatId: string,
): Promise<ConversationState> {
  const supabase = getSupabaseClient();
  if (!supabase) return getMemoryConversation(chatId);

  try {
    const { data, error } = await supabase
      .from("bot_conversations")
      .select("gemini_interaction_id, interaction_mode, pending_action")
      .eq("chat_id", chatId)
      .maybeSingle<Pick<ConversationRow, keyof ConversationState>>();

    if (error) throw error;
    if (!data) return getMemoryConversation(chatId);

    const state: ConversationState = {
      interaction_mode: data.interaction_mode,
      pending_action: data.pending_action,
      gemini_interaction_id: data.gemini_interaction_id,
    };
    memoryConversations.set(chatId, state);
    return state;
  } catch (error) {
    console.warn(
      "Could not load conversation state from Supabase.",
      error instanceof Error ? error.message : "Unknown error.",
    );
    return getMemoryConversation(chatId);
  }
}

export async function saveConversationState(
  chatId: string,
  update: Pick<ConversationState, "interaction_mode" | "pending_action"> & {
    clearGeminiHistory?: boolean;
  },
): Promise<void> {
  const previous = await getConversationState(chatId);
  const nextState: ConversationState = {
    interaction_mode: update.interaction_mode,
    pending_action: update.pending_action,
    gemini_interaction_id: update.clearGeminiHistory
      ? null
      : previous.gemini_interaction_id,
  };

  try {
    await saveConversationRow(chatId, nextState);
  } catch (error) {
    console.warn(
      "Could not save conversation state in Supabase; keeping it in memory.",
      error instanceof Error ? error.message : "Unknown error.",
    );
  }
}

export async function getPreviousInteractionId(
  chatId: string,
): Promise<string | null> {
  return (await getConversationState(chatId)).gemini_interaction_id;
}

export async function saveInteractionId(
  chatId: string,
  interactionId: string,
): Promise<void> {
  const previous = await getConversationState(chatId);
  await saveConversationRow(chatId, {
    ...previous,
    gemini_interaction_id: interactionId,
  });
}
