"use server";
import { revalidatePath } from "next/cache";
import { isPageType } from "@hntn/sigmere";
import { supabaseServer } from "@hntn/core/supabase/server";

/** Owner correction of a page's type. Empty = go back to automatic detection. RLS + the RPC check edit rights. */
export async function setPageType(siteId: string, form: FormData): Promise<void> {
  const path = String(form.get("path") ?? "").slice(0, 500);
  const type = String(form.get("type") ?? "");
  if (!path.startsWith("/") || (type !== "" && !isPageType(type))) return;
  const db = await supabaseServer();
  await db.rpc("set_page_type", { p_site: siteId, p_path: path, p_type: type === "" ? null : type });
  revalidatePath(`/${siteId}/site-health`);
  revalidatePath(`/${siteId}/journey-map`);
}
