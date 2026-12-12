import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export type SupabaseAccessTokenProvider = (
  forceRefresh?: boolean,
) => Promise<string | null>;

const projectUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? "";
const publishableKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";

export const isSupabaseConfigured = Boolean(projectUrl && publishableKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(projectUrl, publishableKey, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        persistSession: true,
      },
    })
  : null;

export function getSupabaseClient(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      "Supabase is not configured. Add the public project URL and publishable key to frontend/.env.local.",
    );
  }
  return supabase;
}

export async function getSupabaseAccessToken(
  forceRefresh = false,
): Promise<string | null> {
  if (!supabase) return null;
  if (forceRefresh) {
    const { data, error } = await supabase.auth.refreshSession();
    return error ? null : (data.session?.access_token ?? null);
  }
  const { data, error } = await supabase.auth.getSession();
  return error ? null : (data.session?.access_token ?? null);
}
