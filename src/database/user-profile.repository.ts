import { getSupabaseClient } from "./supabase.client.js";

export type OnboardingState = "awaiting_name" | "ready";

export interface UserProfile {
  user_jid: string;
  display_name: string | null;
  onboarding_state: OnboardingState;
  created_at?: string;
  updated_at: string;
}

let warnedAboutMissingSupabase = false;
const memoryProfiles = new Map<string, UserProfile>();

function getProfileClient(): ReturnType<typeof getSupabaseClient> {
  const supabase = getSupabaseClient();
  if (!supabase && !warnedAboutMissingSupabase) {
    console.warn(
      "Supabase is not configured; onboarding profiles will only last until restart.",
    );
    warnedAboutMissingSupabase = true;
  }
  return supabase;
}

export async function getUserProfile(
  userJid: string,
): Promise<UserProfile | null> {
  const supabase = getProfileClient();
  if (!supabase) {
    return memoryProfiles.get(userJid) ?? null;
  }

  try {
    const { data, error } = await supabase
      .from("bot_users")
      .select("user_jid, display_name, onboarding_state, created_at, updated_at")
      .eq("user_jid", userJid)
      .maybeSingle<UserProfile>();

    if (error) {
      console.warn("Could not load a bot user profile from Supabase.", error);
      return memoryProfiles.get(userJid) ?? null;
    }

    if (data) {
      memoryProfiles.set(userJid, data);
    }
    return data ?? memoryProfiles.get(userJid) ?? null;
  } catch (error) {
    console.warn(
      "Could not connect to Supabase to load a bot user profile.",
      error instanceof Error ? error.message : "Unknown error.",
    );
    return memoryProfiles.get(userJid) ?? null;
  }
}

async function saveProfile(profile: UserProfile): Promise<void> {
  memoryProfiles.set(profile.user_jid, profile);
  const supabase = getProfileClient();
  if (!supabase) {
    return;
  }

  try {
    const { error } = await supabase
      .from("bot_users")
      .upsert(profile, { onConflict: "user_jid" });
    if (error) {
      console.warn("Could not save a bot user profile in Supabase.", error);
    }
  } catch (error) {
    console.warn(
      "Could not connect to Supabase to save a bot user profile.",
      error instanceof Error ? error.message : "Unknown error.",
    );
  }
}

export async function startUserOnboarding(userJid: string): Promise<void> {
  const timestamp = new Date().toISOString();
  await saveProfile({
    user_jid: userJid,
    display_name: null,
    onboarding_state: "awaiting_name",
    updated_at: timestamp,
  });
}

export async function completeUserOnboarding(
  userJid: string,
  displayName: string,
): Promise<void> {
  const timestamp = new Date().toISOString();
  await saveProfile({
    user_jid: userJid,
    display_name: displayName,
    onboarding_state: "ready",
    updated_at: timestamp,
  });
}
