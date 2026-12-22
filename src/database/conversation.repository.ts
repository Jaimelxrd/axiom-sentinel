import { createClient, type SupabaseClient } from "@supabase/supabase-js";

interface ConversationRow {
  chat_id: string;
  gemini_interaction_id: string;
  updated_at: string;
}

let client: SupabaseClient | undefined;

function getClient(): SupabaseClient | undefined {
  const url = process.env.SUPABASE_URL?.trim();
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !secretKey) {
    return undefined;
  }

  client ??= createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
  return client;
}

export async function getPreviousInteractionId(
  chatId: string,
): Promise<string | null> {
  const supabase = getClient();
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
  const supabase = getClient();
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
