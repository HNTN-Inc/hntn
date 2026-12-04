import type { supabaseAdmin } from "@hntn/core/supabase/admin";

/** The service-role client type, without depending on supabase-js directly. */
export type SupabaseClient = ReturnType<typeof supabaseAdmin>;
