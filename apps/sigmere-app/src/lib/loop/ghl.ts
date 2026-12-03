import "server-only";
import type { SupabaseClient } from "./types";
import { contactHashes, ghlGet, ghlOutcome, sgVidFrom, type GhlContact, type GhlOpportunity } from "@hntn/sigmere/outcomes";

export interface GhlConnection {
  id: string;
  site_id: string;
  external_account_id: string; // location id
  last_sync_at: string | null;
  config: { sg_vid_field_ids?: string[]; stage_names?: Record<string, string> };
}

const STAGE_RANK: Record<string, number> = { new: 0, unknown: 0, booked: 1, showed: 2, won: 3, lost: 3 };

/** Checks a Private Integration token + location id before saving them. Returns the location's name. */
export async function verifyGhl(token: string, locationId: string) {
  const r = await ghlGet<{ location?: { name?: string } }>(token, `/locations/${encodeURIComponent(locationId)}`);
  await ghlGet(token, "/opportunities/search", { location_id: locationId, limit: 1 });
  return r.location?.name ?? null;
}

async function setup(token: string, locationId: string) {
  const [fields, pipes] = await Promise.all([
    ghlGet<{ customFields?: { id: string; name?: string; fieldKey?: string }[] }>(token, `/locations/${encodeURIComponent(locationId)}/customFields`).catch(() => ({ customFields: [] })),
    ghlGet<{ pipelines?: { id: string; stages?: { id: string; name: string }[] }[] }>(token, "/opportunities/pipelines", { locationId }),
  ]);
  const sgVid = (fields.customFields ?? []).filter((f) => /sg_?vid/i.test(`${f.fieldKey ?? ""} ${f.name ?? ""}`)).map((f) => f.id);
  const stageNames: Record<string, string> = {};
  for (const p of pipes.pipelines ?? []) for (const s of p.stages ?? []) stageNames[s.id] = s.name;
  return { sgVid, stageNames };
}

/**
 * Opportunities changed since the last sync → outcomes on the matching Sigmere lead.
 * Match: the sg_vid hidden field first, then the contact's email/phone hash against visitor identities.
 * The CRM's amount is real revenue (value_state = crm). Stages never move backwards except to lost.
 */
export async function syncGhl(admin: SupabaseClient, conn: GhlConnection, token: string, now = new Date()) {
  const loc = conn.external_account_id;
  const { sgVid, stageNames } = await setup(token, loc);
  const since = conn.last_sync_at ? Date.parse(conn.last_sync_at) - 3_600_000 : now.getTime() - 90 * 86_400_000;
  const opps: GhlOpportunity[] = [];
  let page = 1;
  while (page <= 20) {
    const r = await ghlGet<{ opportunities?: GhlOpportunity[]; meta?: { nextPage?: number | null } }>(token, "/opportunities/search", { location_id: loc, limit: 100, page });
    const batch = r.opportunities ?? [];
    opps.push(...batch);
    if (!batch.length || !r.meta?.nextPage) break;
    page++;
  }
  let matched = 0, updated = 0, unmatched = 0;
  const vidFields = new Set(sgVid);
  for (const o of opps) {
    if (o.updatedAt && Date.parse(o.updatedAt) < since) continue;
    const out = ghlOutcome(o, o.pipelineStageId ? stageNames[o.pipelineStageId] ?? null : null);
    if (!out || !o.contactId) continue;
    const contact = (await ghlGet<{ contact: GhlContact }>(token, `/contacts/${encodeURIComponent(o.contactId)}`).catch(() => null))?.contact;
    if (!contact) continue;
    let visitor = sgVidFrom(contact, vidFields);
    if (!visitor) {
      const h = await contactHashes(contact);
      for (const [k, v] of [["email_sha256", h.email_sha256], ["phone_sha256", h.phone_sha256]] as const) {
        if (!v || visitor) continue;
        const { data } = await admin.from("visitors").select("id").eq("site_id", conn.site_id).eq(`identity_hashes->>${k}`, v).limit(1).maybeSingle();
        visitor = (data?.id as string) ?? null;
      }
    }
    if (!visitor) { unmatched++; continue; }
    const { data: lead } = await admin.from("leads").select("id, status, value_cents, outcome_source").eq("site_id", conn.site_id).eq("visitor_id", visitor)
      .eq("is_test", false).eq("is_spam", false).is("dedupe_of", null).order("ts", { ascending: false }).limit(1).maybeSingle();
    if (!lead) { unmatched++; continue; }
    matched++;
    const same = lead.status === out.stage && (out.stage !== "won" || lead.value_cents === out.value_cents);
    const backwards = out.stage !== "lost" && (STAGE_RANK[lead.status as string] ?? 0) > (STAGE_RANK[out.stage] ?? 0);
    if (same || backwards) continue;
    const at = o.lastStatusChangeAt ?? o.lastStageChangeAt ?? o.updatedAt ?? now.toISOString();
    await admin.from("leads").update({
      status: out.stage, outcome_source: "crm", outcome_at: at,
      value_cents: out.stage === "won" ? out.value_cents : lead.value_cents, value_state: out.stage === "won" && out.value_cents != null ? "crm" : null,
    }).eq("id", lead.id as string);
    await admin.from("outcomes").insert({ lead_id: lead.id, site_id: conn.site_id, stage: out.stage, value_cents: out.value_cents, source: "crm", ts: at });
    await admin.from("outcome_asks").update({ answered_at: now.toISOString(), answer: out.stage === "lost" ? "not_a_fit" : out.stage }).eq("lead_id", lead.id as string).is("answered_at", null);
    updated++;
  }
  await admin.from("connections").update({ config: { ...conn.config, sg_vid_field_ids: sgVid }, last_sync_at: now.toISOString(), last_error: null, status: "active" }).eq("id", conn.id);
  return { seen: opps.length, matched, updated, unmatched };
}
