import { supabaseServer } from "@hntn/core/supabase/server";
import { channelShort, collapse } from "@hntn/sigmere";
import { siteDetail } from "@/lib/site-detail";
import { pageFilters } from "@/lib/filters";
import { visitsFor } from "@/lib/customers";

export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = { new: "Waiting", booked: "Booked", showed: "Showed", won: "Paid", lost: "Not a fit", unknown: "Unknown" };
const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  // keep spreadsheets from running formulas
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/**
 * CSV of journeys and outcomes for analysis (not a contact export: no names, emails or phone numbers).
 * Same filters as the page; `tab` = all | paid | booked | waiting. Up to 5,000 rows.
 */
export async function GET(req: Request, { params }: { params: Promise<{ site: string }> }) {
  const { site: siteId } = await params;
  const site = await siteDetail(siteId);
  if (!site) return new Response("Not found", { status: 404 });
  const url = new URL(req.url);
  const { range, pf } = pageFilters(url.searchParams);
  const tab = url.searchParams.get("tab") ?? "all";
  const db = await supabaseServer();
  const { data, error } = await db.rpc("f_leads", { p_site: siteId, p_from: range.from.toISOString(), p_to: range.to.toISOString(), p_f: pf })
    .select("id, ts, kind, status, value_cents, outcome_source, is_spam, dedupe_of, fsa, channel, visitor_id").limit(5000);
  if (error) return new Response("Couldn't export", { status: 500 });
  type Row = { id: string; ts: string; kind: string; status: string; value_cents: number | null; outcome_source: string; is_spam: boolean; dedupe_of: string | null; fsa: string | null; channel: string; visitor_id: string | null };
  let rows = ((data ?? []) as Row[]).filter((r) => !r.is_spam && !r.dedupe_of);
  if (tab === "paid") rows = rows.filter((r) => r.status === "won");
  else if (tab === "booked") rows = rows.filter((r) => ["booked", "showed", "won"].includes(r.status));
  else if (tab === "waiting") rows = rows.filter((r) => r.status === "new");
  const visits = await visitsFor(siteId, new Map(rows.filter((r) => r.visitor_id).slice(0, 1000).map((r) => [r.visitor_id!, new Date(r.ts)])));
  const lines = [["date", "kind", "status", "value", "value_is_real", "started_by", "closed_by", "path", "visits", "area"].join(",")];
  for (const r of rows.sort((a, b) => b.ts.localeCompare(a.ts))) {
    const v = r.visitor_id ? visits.get(r.visitor_id) ?? [] : [];
    const seq = collapse(v.map((x) => x.channel));
    lines.push([
      r.ts.slice(0, 10), r.kind, STATUS[r.status] ?? r.status, r.status === "won" && r.value_cents != null ? (r.value_cents / 100).toFixed(2) : "",
      r.status === "won" && r.value_cents != null && r.outcome_source !== "none" ? "yes" : "", seq[0] ? channelShort(seq[0]) : channelShort(r.channel),
      channelShort(seq[seq.length - 1] ?? r.channel), seq.map(channelShort).join(" > "), v.length || "", r.fsa ?? "",
    ].map(cell).join(","));
  }
  return new Response(lines.join("\n") + "\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="sigmere-customers-${range.from.toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    },
  });
}
