"use client";
import { createBrowserClient } from "@supabase/ssr";
import { publicSupabaseEnv } from "../env";

export function supabaseBrowser() {
  const { url, anonKey } = publicSupabaseEnv();
  return createBrowserClient(url, anonKey, { db: { schema: "sigmere" } });
}
