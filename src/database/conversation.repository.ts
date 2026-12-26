import { getSupabaseClient } from "./supabase.client.js";

interface ConversationRow {
  chat_id: string;
  gemini_interaction_id: string;
  updated_at: string;
}

export async function getPreviousInteractionId(
  chatId: string,
): Promise<string | null> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return null;
  }

  const { data, error } = await supabase
    .from("bot_conversations")
    .select("gemini_interaction_id")
    .eq("chat_id", chatId)
    .maybeSingle<Pick<ConversationRow, "gemini_interaction_id">>();

  if (error) {
    throw error;
  }

  return data?.gemini_interaction_id ?? null;
}

export async function saveInteractionId(
  chatId: string,
  interactionId: string,
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return;
  }

  const { error } = await supabase.from("bot_conversations").upsert(
    {
      chat_id: chatId,
      gemini_interaction_id: interactionId,
      updated_at: new Date().toISOString(),
    } satisfies ConversationRow,
    { onConflict: "chat_id" },
  );

  if (error) {
    throw error;
  }
}
