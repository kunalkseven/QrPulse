import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AppConfig } from "./env.js";

/**
 * Backend-only Supabase client using the service role key.
 * NEVER expose SUPABASE_SERVICE_ROLE_KEY to Next.js or client bundles.
 */
export function createSupabaseAdminClient(config: AppConfig): SupabaseClient {
  return createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
