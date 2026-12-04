"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@hntn/core/supabase/server";
import { areaChange, parseFilters } from "@hntn/sigmere";
import { siteDetail } from "@/lib/site-detail";
import { areasData } from "@/lib/areas";
import { pageFilters } from "@/lib/filters";

/**
 * "Shift the budget (preview)": drafts location bid changes as ONE recommendation in the Fix list.
 * It never touches the ad account; applying it needs the owner's approval (and the AI-changes phase).
 * With `code`, drafts the change for that one area only. Re-running replaces the open draft.
 */
export async function draftAreaShift(siteId: string, query: string, code?: string): Promise<{ ok: boolean; error?: string; n?: number }> {
  const site = await siteDetail(siteId);
  if (!site) return { ok: false, error: "No such site." };
  const sp = Object.fromEntries(new URLSearchParams(query));
  const { range, pf } = pageFilters(sp);
  const data = await areasData(site, range, pf, { drops: false });
  if (!data.report.ready) return { ok: false, error: "Not enough customers on the map yet to judge areas, so there's nothing safe to change." };
  const pick = data.report.areas.filter((a) => (code ? a.code === code : ["cut", "reduce", "boost"].includes(a.action)));
  const changes = pick.map((a) => ({ code: a.code, action: a.action, change: areaChange(a), spend_cents: a.cents, customers: a.customers, gap_pts: Math.round(a.gap * 10) / 10 })).filter((c) => c.change);
  if (!changes.length) return { ok: false, error: "Nothing to change in these areas." };
  const waste = changes.filter((c) => c.action === "cut").reduce((s, c) => s + c.spend_cents, 0);
  const months = Math.max(range.days / 30, 1 / 30);
  const db = await supabaseServer();
  const kind = code ? `area_shift:${code}` : "area_shift";
  const row = {
    site_id: siteId, kind,
    title: code ? `${changes[0]!.change}` : `Shift ad budget away from ${changes.filter((c) => c.action !== "boost").length} areas, toward ${changes.filter((c) => c.action === "boost").length}`,
    why: code ? `From the Area map (${range.days} days).` : `${changes.length} areas from the Area map (${range.days} days). Spend with no customers: about ${Math.round(waste / 100)} dollars.`,
    impact: { cents_month: Math.round(waste / months), source: "Area map", filters: parseFilters(sp) },
    payload: { platform: "google_ads", changes, range: { from: range.from.toISOString(), to: range.to.toISOString() } },
    status: "open",
  };
  const { data: open } = await db.from("recommendations").select("id").eq("site_id", siteId).eq("kind", kind).eq("status", "open").limit(1).maybeSingle();
  const { error } = open
    ? await db.from("recommendations").update(row).eq("id", open.id)
    : await db.from("recommendations").insert(row);
  if (error) return { ok: false, error: "Couldn't save the draft. You may not have edit access." };
  revalidatePath(`/${siteId}/fix-list`);
  revalidatePath(`/${siteId}/sources`);
  return { ok: true, n: changes.length };
}
