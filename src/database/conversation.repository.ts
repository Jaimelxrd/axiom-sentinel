import { getSupabaseClient } from "./supabase.client.js";

interface ConversationRow {
  chat_id: string;
  gemini_interaction_id: string | null;
  interaction_mode: InteractionMode;
  current_menu: MenuSection | null;
  pending_action: PendingAction;
  productivity_flow: ProductivityFlow | null;
  updated_at: string;
}

export type InteractionMode = "navigation" | "chat" | "feature";
export type MenuSection = "ai" | "media" | "tools" | "account";
export type PendingAction =
  | "transcribe_audio"
  | "create_sticker"
  | "download_video"
  | "calculator"
  | "tasks"
  | "reminders"
  | "translate"
  | "summarize_text"
  | "summarize_conversation"
  | "web_search"
  | "programming"
  | null;

export interface ConversationState {
  interaction_mode: InteractionMode;
  current_menu: MenuSection | null;
  pending_action: PendingAction;
  gemini_interaction_id: string | null;
  productivity_flow: ProductivityFlow | null;
}

export interface ProductivityFlow {
  kind: "tasks" | "reminders";
  step: string;
  draft: Record<string, unknown>;
  ids?: string[];
  selectedId?: string;
  returnStep?: string;
}

const memoryConversations = new Map<string, ConversationState>();

function getMemoryConversation(chatId: string): ConversationState {
  return (
    memoryConversations.get(chatId) ?? {
      interaction_mode: "navigation",
      current_menu: null,
      pending_action: null,
      gemini_interaction_id: null,
      productivity_flow: null,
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
      current_menu: state.current_menu,
      pending_action: state.pending_action,
      productivity_flow: state.productivity_flow,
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
      .select("gemini_interaction_id, interaction_mode, current_menu, pending_action, productivity_flow")
      .eq("chat_id", chatId)
      .maybeSingle<Pick<ConversationRow, keyof ConversationState>>();

    if (error) throw error;
    if (!data) return getMemoryConversation(chatId);

    const state: ConversationState = {
      interaction_mode: data.interaction_mode,
      current_menu: data.current_menu,
      pending_action: data.pending_action,
      gemini_interaction_id: data.gemini_interaction_id,
      productivity_flow: data.productivity_flow ?? null,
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
    current_menu?: MenuSection | null;
    clearGeminiHistory?: boolean;
    productivity_flow?: ProductivityFlow | null;
  },
): Promise<void> {
  const previous = await getConversationState(chatId);
  const nextState: ConversationState = {
    interaction_mode: update.interaction_mode,
    current_menu: "current_menu" in update ? update.current_menu ?? null : previous.current_menu,
    pending_action: update.pending_action,
    gemini_interaction_id: update.clearGeminiHistory
      ? null
      : previous.gemini_interaction_id,
    productivity_flow: "productivity_flow" in update
      ? update.productivity_flow ?? null
      : previous.productivity_flow,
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
