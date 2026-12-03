"use server";
import { redirect } from "next/navigation";
import { supabaseServer } from "@hntn/core/supabase/server";
import { logError } from "@hntn/core/log";
import { normaliseDomain } from "@/lib/domain";

export async function createSite(_: unknown, form: FormData): Promise<{ error?: string }> {
  const domain = normaliseDomain(String(form.get("website") ?? ""));
  if (!domain) return { error: "That doesn’t look like a website address. Try something like yourbusiness.ca" };
  const db = await supabaseServer();
  const { data: ws, error: wsErr } = await db.rpc("create_workspace", { p_name: domain, p_kind: "business" });
  if (wsErr || !ws) {
    await logError(wsErr ?? new Error("create_workspace returned nothing"), { app: "sigmere-app", route: "/start" });
    return { error: "We couldn’t set that up. Try again in a moment." };
  }
  const { data: site, error } = await db
    .from("sites")
    .insert({ workspace_id: ws as string, domain, allowed_origins: [domain, `www.${domain}`] })
    .select("id")
    .single();
  if (error || !site) {
    await logError(error ?? new Error("site insert returned nothing"), { app: "sigmere-app", route: "/start", workspaceId: ws as string });
    return { error: "We couldn’t add that website. Try again in a moment." };
  }
  redirect(`/start/${site.id}/install`);
}
