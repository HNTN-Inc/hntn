import "server-only";
import { createClient } from "@supabase/supabase-js";
import { requireEnv } from "../env";

/**
 * Service-role client. Bypasses RLS: use only in server jobs and the tag ingest path,
 * never in code that runs on behalf of a user request without its own access check.
 */
export function supabaseAdmin() {
  const { NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = requireEnv(
    "NEXT_PUBLIC_SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
  );
  return createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    db: { schema: "sigmere" },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
