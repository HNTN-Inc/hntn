import { normaliseEmail, normalisePhone, sha256Hex } from "@hntn/sigmere/hash";
import { outcomeChanges, parseOutcome } from "@hntn/sigmere/integration";
import { apiAuth, apiError, apiJson, handler, readJson, siteInReach, type ApiContext } from "@/lib/api/http";

export const dynamic = "force-dynamic";

const ASK_ANSWER = { booked: "booked", showed: "booked", won: "won", lost: "not_a_fit" } as const;

/**
 * What happened to a lead, from the agency's or business's CRM: booked, showed, won (with value_cents) or lost.
 * Identify the lead by lead_id, sg_vid (the hidden field the tag adds to forms), email or phone (hashed here,
 * never stored). Same rules as CRM sync: never backwards, repeats are no-ops. If the owner approved sending
 * results to Google Ads, the next loop run uploads it.
 */
export const POST = handler("/api/v1/outcomes", async (req: Request) => {
  const a = await apiAuth(req, "write:outcomes");
  if ("res" in a) return a.res;
  const parsed = parseOutcome(await readJson(req));
  if (!parsed.ok) return apiError(400, "bad_request", parsed.error);
  const o = parsed.value;
  const site = await siteInReach(a.ctx, o.site_id);
  if (!site) return apiError(404, "not_found", "No site with that id for this key.");
  const lead = await findLead(a.ctx, site.id, o);
  if (!lead) return apiError(404, "lead_not_found", "No lead on this site matches. Sigmere may not have seen it (check the scorecard's missed leads).");
  const next = { stage: o.stage, value_cents: o.value_cents ?? null };
  if (!outcomeChanges(lead, next)) return apiJson({ data: { lead_id: lead.id, stage: lead.status, changed: false } });

  const at = o.at ? new Date(o.at).toISOString() : new Date().toISOString();
  const db = a.ctx.admin;
  const { error } = await db.from("leads").update({
    status: o.stage, outcome_source: "crm", outcome_at: at,
    value_cents: o.stage === "won" ? next.value_cents : lead.value_cents,
    value_state: o.stage === "won" && next.value_cents != null ? "crm" : null,
  }).eq("id", lead.id);
  if (error) throw error;
  await db.from("outcomes").insert({ lead_id: lead.id, site_id: site.id, stage: o.stage, value_cents: next.value_cents, source: "crm", ts: at, via: `api:${a.ctx.prefix}` });
  await db.from("outcome_asks").update({ answered_at: new Date().toISOString(), answer: ASK_ANSWER[o.stage] }).eq("lead_id", lead.id).is("answered_at", null);
  return apiJson({ data: { lead_id: lead.id, stage: o.stage, changed: true } });
});

type LeadRow = { id: string; status: string; value_cents: number | null };

async function findLead(ctx: ApiContext, siteId: string, o: { lead_id?: string; sg_vid?: string; email?: string; phone?: string }): Promise<LeadRow | null> {
  const db = ctx.admin;
  const base = () => db.from("leads").select("id, status, value_cents").eq("site_id", siteId).eq("is_spam", false).is("dedupe_of", null).order("ts", { ascending: false }).limit(1);
  if (o.lead_id) {
    const { data } = await db.from("leads").select("id, status, value_cents").eq("site_id", siteId).eq("id", o.lead_id).maybeSingle();
    return (data as LeadRow | null) ?? null;
  }
  if (o.sg_vid) {
    const { data } = await base().eq("visitor_id", o.sg_vid).maybeSingle();
    if (data) return data as LeadRow;
  }
  for (const [col, raw, norm] of [["email_sha256", o.email, normaliseEmail], ["phone_sha256", o.phone, (p: string) => normalisePhone(p)]] as const) {
    const n = raw ? norm(raw) : null;
    if (!n) continue;
    const h = await sha256Hex(n);
    const { data } = await base().eq(col, h).maybeSingle();
    if (data) return data as LeadRow;
    const { data: v } = await db.from("visitors").select("id").eq("site_id", siteId).eq(`identity_hashes->>${col}`, h).limit(1).maybeSingle();
    if (v) {
      const { data: l } = await base().eq("visitor_id", v.id as string).maybeSingle();
      if (l) return l as LeadRow;
    }
  }
  return null;
}
