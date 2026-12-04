import "server-only";
import type { SupabaseClient } from "@/lib/loop/types";
import { crmWebsiteLead, type CrmContact } from "@hntn/sigmere/accuracy";
import { contactHashes, ghlPost, sgVidFrom, type GhlContact } from "@hntn/sigmere/outcomes";

type Contact = CrmContact & GhlContact;

/**
 * Ground truth from GoHighLevel (read-only): contacts added since the last pull, newest first.
 * Only website-sourced contacts (form, booking, chat on this site) count; hand-typed, imported, phone and
 * Facebook lead-form contacts don't. Only hashes and the visitor id are kept, never the contact's details.
 */
export async function pullCrmTruth(
  admin: SupabaseClient,
  conn: { id: string; site_id: string; external_account_id: string; config: { sg_vid_field_ids?: string[]; truth_since?: string } },
  token: string,
  site: { domain: string },
  now = new Date(),
) {
  const since = conn.config.truth_since ? new Date(Date.parse(conn.config.truth_since) - 2 * 3_600_000) : new Date(now.getTime() - 30 * 86_400_000);
  const vidFields = new Set(conn.config.sg_vid_field_ids ?? []);
  let seen = 0, web = 0, page = 1;
  const rows: Record<string, unknown>[] = [];
  while (page <= 10) {
    const r = await ghlPost<{ contacts?: Contact[]; total?: number }>(token, "/contacts/search", {
      locationId: conn.external_account_id,
      pageLimit: 100,
      page,
      filters: [{ field: "dateAdded", operator: "range", value: { gte: since.toISOString() } }],
      sort: [{ field: "dateAdded", direction: "desc" }],
    });
    const batch = r.contacts ?? [];
    for (const c of batch) {
      seen++;
      if (!c.dateAdded || Date.parse(c.dateAdded) < since.getTime()) continue;
      const w = crmWebsiteLead(c, site.domain);
      if (!w.web) continue;
      web++;
      const h = await contactHashes(c);
      rows.push({ site_id: conn.site_id, source: "crm", external_id: c.id, ts: c.dateAdded, kind: w.kind, email_sha256: h.email_sha256, phone_sha256: h.phone_sha256, sg_vid: sgVidFrom(c, vidFields) });
    }
    if (batch.length < 100) break;
    page++;
  }
  if (rows.length) {
    const { error } = await admin.from("truth_leads").upsert(rows, { onConflict: "site_id,source,external_id", ignoreDuplicates: true });
    if (error) throw new Error(`truth_leads: ${error.message}`);
  }
  await admin.from("connections").update({ config: { ...conn.config, truth_since: now.toISOString() } }).eq("id", conn.id);
  return { seen, web };
}
