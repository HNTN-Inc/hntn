import "server-only";
import type { SupabaseClient } from "./types";
import {
  accessToken, clickRows, conversionActionOps, digits, GoogleAds, googleAdsEnv, lastDays, Q, spendRows, SIGMERE_ACTIONS,
  type GoogleAdsEnv, type Row, type UploadStage,
} from "@hntn/sigmere/google-ads";
import { clickConversion, conversionAdjustment, partialFailures, planLoop, type LoopLead, type PriorUpload } from "@hntn/sigmere/loop";

export interface AdsConfig {
  customer_id?: string;
  login_customer_id?: string | null;
  name?: string;
  currency?: string;
  time_zone?: string;
  auto_tagging?: boolean;
  actions?: Partial<Record<UploadStage, string>>;
  /** the owner approved sending results back (spec 7.4) */
  uploads_enabled?: boolean;
  synced_from?: string;
}
export interface AdsConnection {
  id: string;
  workspace_id: string;
  site_id: string;
  status: string;
  config: AdsConfig;
  last_sync_at: string | null;
}

const DAY = 86_400_000;

export function adsEnvOrMissing() {
  return googleAdsEnv();
}

/** A ready client for one connection: refresh token from Vault → access token. Never logs tokens. */
export async function adsFor(admin: SupabaseClient, connectionId: string): Promise<{ ads: GoogleAds; env: GoogleAdsEnv }> {
  const { env, missing } = googleAdsEnv();
  if (!env) throw new Error(`Missing ${missing.join(", ")}`);
  const { data: refresh, error } = await admin.rpc("read_connection_secret", { p_connection: connectionId });
  if (error || !refresh) throw new Error("Google Ads isn't connected (no saved access). Reconnect.");
  return { ads: new GoogleAds(env, await accessToken(env, refresh as string)), env };
}

/** Accounts the person can pick: everything they reach directly, plus client accounts under managers. */
export async function listPickableAccounts(ads: GoogleAds) {
  const ids = await ads.listAccessibleCustomers();
  const out: { id: string; name: string; manager: boolean; via: string | null }[] = [];
  for (const id of ids.slice(0, 20)) {
    try {
      const [c] = await ads.searchAs<{ customer: { id: string; descriptiveName?: string; manager?: boolean } }>(id, id, Q.customer);
      if (!c) continue;
      if (c.customer.manager) {
        const kids = await ads.searchAs<{ customerClient: { id: string; descriptiveName?: string; manager?: boolean; status?: string; level?: string } }>(id, id, Q.children);
        for (const k of kids) {
          if (k.customerClient.manager || String(k.customerClient.level) === "0" || k.customerClient.status !== "ENABLED") continue;
          out.push({ id: String(k.customerClient.id), name: k.customerClient.descriptiveName ?? "", manager: false, via: id });
        }
      } else out.push({ id, name: c.customer.descriptiveName ?? "", manager: false, via: null });
    } catch {
      // an account this login can list but not read (e.g. cancelled) is just left out
    }
  }
  const seen = new Set<string>();
  return out.filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)));
}

export async function readCustomer(ads: GoogleAds, customerId: string, login: string | null) {
  const [c] = await ads.searchAs<{ customer: { id: string; descriptiveName?: string; currencyCode?: string; timeZone?: string; autoTaggingEnabled?: boolean; testAccount?: boolean } }>(customerId, login, Q.customer);
  return c?.customer ?? null;
}

/** Existing "Sigmere · …" conversion actions, by stage. */
export async function readSigmereActions(ads: GoogleAds, customerId: string, login: string | null) {
  const rows = await ads.searchAs<{ conversionAction: { resourceName: string; name: string; status: string } }>(customerId, login, Q.sigmereActions);
  const out: Partial<Record<UploadStage, string>> = {};
  for (const a of SIGMERE_ACTIONS) {
    const hit = rows.find((r) => r.conversionAction.name === a.name && r.conversionAction.status !== "REMOVED");
    if (hit) out[a.stage] = hit.conversionAction.resourceName;
  }
  return out;
}

/** Creates the missing Sigmere conversion actions. Called only from the owner's approval. */
export async function createSigmereActions(ads: GoogleAds, customerId: string, login: string | null, currency: string) {
  const existing = await readSigmereActions(ads, customerId, login);
  const ops = conversionActionOps(currency).filter((o) => !Object.entries(existing).some(([stage]) => SIGMERE_ACTIONS.find((a) => a.stage === stage)?.name === o.create.name));
  if (ops.length) await ads.mutateAs(customerId, login, "/conversionActions:mutate", { operations: ops });
  return readSigmereActions(ads, customerId, login);
}

export async function setAutoTagging(ads: GoogleAds, customerId: string, login: string | null) {
  await ads.mutateAs(customerId, login, "/customers:mutate", {
    customerOperation: { update: { resourceName: `customers/${digits(customerId)}`, autoTaggingEnabled: true }, updateMask: "autoTaggingEnabled" },
  });
}

// ---------------------------------------------------------------------------
// Sync: spend by campaign and day, spend by postal area, search terms, clicks (gclid lookup)
// ---------------------------------------------------------------------------
export async function syncAds(admin: SupabaseClient, conn: AdsConnection, ads: GoogleAds, now = new Date()) {
  const cid = conn.config.customer_id!;
  const login = conn.config.login_customer_id ?? null;
  const first = !conn.last_sync_at;
  // Dates are in the account's time zone: "today" in UTC can be tomorrow in Vancouver.
  const tz = conn.config.time_zone ?? null;
  const days = lastDays(now, first ? 90 : 3, tz);
  const from = days.at(-1)!;
  const to = days[0]!;
  const site = conn.site_id;

  const spend = spendRows(await ads.searchAs<Row>(cid, login, Q.spend(from, to)));
  if (spend.length) await upsertChunks(admin, "ad_spend_daily", spend.map((r) => ({ ...r, site_id: site, platform: "google_ads" })), "site_id,date,platform,campaign_id");

  // Spend by postal area (Canadian FSAs): the most specific place each click came from; names from geo_target_constant.
  // Spend in places Google only knows at city level stays in the campaign totals but not on the FSA map.
  const geo = await ads.searchAs<{ segments: { date: string; geoTargetMostSpecificLocation?: string }; campaign: { id: string }; metrics: { costMicros?: string; impressions?: string; clicks?: string; conversions?: number } }>(cid, login, Q.geo(from, to)).catch(() => []);
  const refs = [...new Set(geo.map((g) => g.segments.geoTargetMostSpecificLocation).filter(Boolean) as string[])];
  const names = new Map<string, string>();
  for (let i = 0; i < refs.length; i += 200) {
    const rows = await ads.searchAs<{ geoTargetConstant: { resourceName: string; name: string } }>(cid, login, Q.geoNames(refs.slice(i, i + 200))).catch(() => []);
    for (const r of rows) names.set(r.geoTargetConstant.resourceName, r.geoTargetConstant.name);
  }
  const geoRows = new Map<string, Record<string, unknown> & { spend_cents: number; impressions: number; clicks: number; platform_conversions: number }>();
  for (const g of geo) {
    const fsa = (names.get(g.segments.geoTargetMostSpecificLocation ?? "") ?? "").toUpperCase().match(/^[A-Z]\d[A-Z]/)?.[0];
    if (!fsa) continue;
    const k = `${g.segments.date}|${g.campaign.id}|${fsa}`;
    const row = geoRows.get(k) ?? { site_id: site, date: g.segments.date, platform: "google_ads", campaign_id: String(g.campaign.id), geo_level: "fsa", geo_code: fsa, spend_cents: 0, impressions: 0, clicks: 0, platform_conversions: 0 };
    row.spend_cents += Math.round(Number(g.metrics.costMicros ?? 0) / 10_000);
    row.impressions += Number(g.metrics.impressions ?? 0);
    row.clicks += Number(g.metrics.clicks ?? 0);
    row.platform_conversions += Number(g.metrics.conversions ?? 0);
    geoRows.set(k, row);
  }
  if (geoRows.size) await upsertChunks(admin, "geo_spend_daily", [...geoRows.values()], "site_id,date,platform,campaign_id,geo_level,geo_code");

  const terms = await ads.searchAs<{ segments: { date: string; keyword?: { info?: { text?: string } } }; campaign: { id: string }; adGroup: { id: string }; searchTermView: { searchTerm: string }; metrics: { costMicros?: string; impressions?: string; clicks?: string; conversions?: number } }>(cid, login, Q.searchTerms(from, to)).catch(() => []);
  const termRows = new Map<string, Record<string, unknown>>();
  for (const t of terms) {
    const k = `${t.segments.date}|${t.campaign.id}|${t.adGroup.id}|${t.searchTermView.searchTerm}`;
    const prev = termRows.get(k) as { spend_cents: number; impressions: number; clicks: number; platform_conversions: number } | undefined;
    const add = { spend_cents: Math.round(Number(t.metrics.costMicros ?? 0) / 10_000), impressions: Number(t.metrics.impressions ?? 0), clicks: Number(t.metrics.clicks ?? 0), platform_conversions: Number(t.metrics.conversions ?? 0) };
    termRows.set(k, {
      site_id: site, date: t.segments.date, platform: "google_ads", campaign_id: String(t.campaign.id), adgroup_id: String(t.adGroup.id),
      search_term: t.searchTermView.searchTerm, keyword: t.segments.keyword?.info?.text ?? null,
      spend_cents: (prev?.spend_cents ?? 0) + add.spend_cents, impressions: (prev?.impressions ?? 0) + add.impressions,
      clicks: (prev?.clicks ?? 0) + add.clicks, platform_conversions: (prev?.platform_conversions ?? 0) + add.platform_conversions,
    });
  }
  if (termRows.size) await upsertChunks(admin, "search_terms_daily", [...termRows.values()], "site_id,date,platform,campaign_id,adgroup_id,search_term");

  // click_view: one day per query (API rule). First sync looks back 30 days so recent visits can be
  // matched to their keyword; later syncs the last 3 days. These are click ids for lookup, not a click
  // count: click_view also lists clicks Google didn't charge for, so counts come from ad_spend_daily.
  let clicks = 0;
  for (const day of lastDays(now, first ? 30 : 3, tz)) {
    const rows = clickRows(await ads.searchAs<Row>(cid, login, Q.clicks(day)).catch((): Row[] => []));
    clicks += rows.length;
    if (rows.length)
      await upsertChunks(admin, "ad_clicks", rows.map((c) => ({
        site_id: site, platform: "google_ads", click_id: c.gclid, date: c.date, campaign_id: c.campaign_id, campaign_name: c.campaign_name,
        adgroup_id: c.adgroup_id, adgroup_name: c.adgroup_name, keyword: c.keyword, match_type: c.match_type, geo_ref: c.postal_ref ?? c.city_ref,
      })), "site_id,platform,click_id");
  }
  // Fill campaign / ad group / keyword on the visit sources those clicks created
  const { data: open } = await admin.from("sources").select("id, click_id").eq("site_id", site).eq("click_id_type", "gclid").is("campaign_id", null).limit(500);
  for (const s of open ?? []) {
    const { data: c } = await admin.from("ad_clicks").select("campaign_id, adgroup_id, keyword").eq("site_id", site).eq("click_id", s.click_id as string).maybeSingle();
    if (c) await admin.from("sources").update({ campaign_id: c.campaign_id, adgroup_id: c.adgroup_id, keyword: c.keyword, confidence: "confirmed" }).eq("id", s.id as string);
  }
  return { spendRows: spend.length, geoRows: geoRows.size, terms: termRows.size, clicks };
}

async function upsertChunks(admin: SupabaseClient, table: string, rows: Record<string, unknown>[], onConflict: string) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await admin.from(table).upsert(rows.slice(i, i + 500), { onConflict });
    if (error) throw new Error(`${table}: ${error.message}`);
  }
}

// ---------------------------------------------------------------------------
// Send results back: uploads + adjustments, recorded row by row
// ---------------------------------------------------------------------------
/**
 * opts.accuracyOk = the accuracy gate (DIRECTION.md). While closed, nothing new or restated goes to Google;
 * taking back junk that was already sent still happens, because that only makes Google's numbers more correct.
 */
export async function sendResults(admin: SupabaseClient, conn: AdsConnection, ads: GoogleAds, opts: { estimateApproved: boolean; accuracyOk?: boolean; now?: Date }) {
  const now = opts.now ?? new Date();
  const cfg = conn.config;
  if (!cfg.uploads_enabled || !cfg.actions?.lead || !cfg.actions.booked || !cfg.actions.won) return { sent: 0, failed: 0, retracted: 0, skipped: 0 };
  const since = new Date(now.getTime() - 90 * DAY).toISOString();
  const { data: cands, error } = await admin.rpc("loop_candidates", { p_site: conn.site_id, p_since: since });
  if (error) throw new Error(`loop_candidates: ${error.message}`);
  const leads = (cands ?? []) as LoopLead[];
  if (!leads.length) return { sent: 0, failed: 0, retracted: 0, skipped: 0 };
  const { data: prior } = await admin.from("conversion_uploads").select("lead_id, action, kind, status, value_cents").eq("site_id", conn.site_id).eq("platform", "google_ads");
  const approved = new Set(opts.estimateApproved ? leads.filter((l) => l.value_state === "local_estimate").map((l) => l.lead_id) : []);
  const full = planLoop(leads, (prior ?? []) as PriorUpload[], { now, approvedEstimates: approved });
  const gated = opts.accuracyOk === false;
  const plan = gated ? { ...full, uploads: [], adjustments: full.adjustments.filter((a) => a.kind === "retract") } : full;
  const held = gated ? full.uploads.length + full.adjustments.filter((a) => a.kind !== "retract").length : 0;
  const ctx = { actions: cfg.actions as Record<UploadStage, string>, currency: cfg.currency ?? "CAD", leads: new Map(leads.map((l) => [l.lead_id, l])) };
  const cid = cfg.customer_id!;
  const login = cfg.login_customer_id ?? null;
  let sent = 0, failed = 0, retracted = 0;

  for (let i = 0; i < plan.uploads.length; i += 200) {
    const batch = plan.uploads.slice(i, i + 200);
    // clear earlier whole-request failures for these stages, then record this attempt
    for (const u of batch) await admin.from("conversion_uploads").delete().eq("lead_id", u.lead_id).eq("platform", "google_ads").eq("action", u.stage).eq("kind", "upload").eq("status", "retry");
    const { data: rows } = await admin.from("conversion_uploads").insert(batch.map((u) => ({
      site_id: conn.site_id, lead_id: u.lead_id, platform: "google_ads", action: u.stage, kind: "upload", stage: u.stage === "lead" ? null : u.stage,
      order_id: u.order_id, value_cents: u.value_cents, value_state: u.value_state === "owner" || u.value_state === "crm" || u.value_state === "local_estimate" ? u.value_state : null,
      estimate_approved: u.value_state === "local_estimate", match_type: u.match_type, click_id_type: u.click_id_type, conversion_at: u.conversion_at,
      outcome_at: u.outcome_at, status: "queued",
    }))).select("id, lead_id, action");
    let errs = new Map<number, string>();
    let whole: string | null = null;
    try {
      const res = await ads.mutateAs<unknown>(cid, login, ":uploadClickConversions", { conversions: batch.map((u) => clickConversion(u, ctx)), partialFailure: true });
      errs = partialFailures(res);
    } catch (e) {
      whole = (e as Error).message;
    }
    for (const [j, u] of batch.entries()) {
      const row = rows?.find((r) => r.lead_id === u.lead_id && r.action === u.stage);
      if (!row) continue;
      const err = whole ?? errs.get(j) ?? null;
      const patch = !err ? { status: "sent", sent_at: new Date().toISOString(), error: null, attempts: 1 }
        : { status: whole ? "retry" : "failed", error: err.slice(0, 300), attempts: 1 };
      await admin.from("conversion_uploads").update(patch).eq("id", row.id);
      err ? failed++ : sent++;
    }
  }

  if (plan.adjustments.length) {
    await admin.from("conversion_uploads").delete().eq("site_id", conn.site_id).eq("platform", "google_ads").in("kind", ["retract", "restate"]).eq("status", "retry");
    let errs = new Map<number, string>();
    let whole: string | null = null;
    try {
      const res = await ads.mutateAs<unknown>(cid, login, ":uploadConversionAdjustments", { conversionAdjustments: plan.adjustments.map((a) => conversionAdjustment(a, ctx, now)), partialFailure: true });
      errs = partialFailures(res);
    } catch (e) {
      whole = (e as Error).message;
    }
    await admin.from("conversion_uploads").insert(plan.adjustments.map((a, j) => {
      const err = whole ?? errs.get(j) ?? null;
      if (!err) retracted++;
      return {
        site_id: conn.site_id, lead_id: a.lead_id, platform: "google_ads", action: a.stage, kind: a.kind, order_id: a.order_id, value_cents: a.value_cents,
        status: err ? (whole ? "retry" : "failed") : "sent", sent_at: err ? null : new Date().toISOString(), error: err ? `${err} (${a.reason})`.slice(0, 300) : null, outcome_at: now.toISOString(), attempts: 1,
      };
    }));
  }
  return { sent, failed, retracted, skipped: plan.skipped.length, held };
}
