import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const SUPABASE_REQUEST_TIMEOUT_MS = 6_000;

let client: SupabaseClient | undefined;

const fetchWithTimeout: typeof fetch = (input, init) => {
  const signals = [AbortSignal.timeout(SUPABASE_REQUEST_TIMEOUT_MS)];
  if (init?.signal) {
    signals.push(init.signal);
  }

  return fetch(input, {
    ...init,
    signal: AbortSignal.any(signals),
  });
};

export function getSupabaseClient(): SupabaseClient | undefined {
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
    global: {
      fetch: fetchWithTimeout,
    },
  });
  return client;
}
