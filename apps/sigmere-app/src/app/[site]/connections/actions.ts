"use server";
import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { supabaseServer } from "@hntn/core/supabase/server";
import { digits } from "@hntn/sigmere/google-ads";
import { siteDetail } from "@/lib/site-detail";
import { adsFor, createSigmereActions, readCustomer, readSigmereActions, setAutoTagging, type AdsConfig } from "@/lib/loop/google";
import { verifyGhl } from "@/lib/loop/ghl";
import { runLoopJob } from "@/lib/loop/job";
import { INBOX_DOMAIN, newInboxToken } from "@/lib/accuracy/inbox";

type Result = { ok: boolean; message: string };

/** Every action here needs a workspace owner/admin (checked as the signed-in user, through RLS). */
async function guard(siteId: string) {
  const site = await siteDetail(siteId);
  if (!site) return null;
  const db = await supabaseServer();
  const [{ data: ok }, { data: { user } }] = await Promise.all([db.rpc("can_admin", { ws: site.workspace_id }), db.auth.getUser()]);
  if (!ok || !user) return null;
  const admin = supabaseAdmin();
  const { data: conn } = await admin.from("connections").select("id, workspace_id, site_id, status, config, last_sync_at").eq("site_id", siteId).eq("provider", "google_ads").maybeSingle();
  return { site, user, admin, conn: conn as { id: string; workspace_id: string; site_id: string; status: string; config: AdsConfig; last_sync_at: string | null } | null };
}
const denied: Result = { ok: false, message: "Only the workspace owner or an admin can do this." };
const done = (siteId: string, message: string): Result => (revalidatePath(`/${siteId}/connections`), { ok: true, message });
const fail = (e: unknown): Result => ({ ok: false, message: (e as Error).message || "Something went wrong." });

/** Read-only: pick which Google Ads account belongs to this site. Nothing in the account changes. */
export async function pickAccount(siteId: string, customerId: string, via: string | null): Promise<Result> {
  const g = await guard(siteId);
  if (!g?.conn) return denied;
  try {
    const { ads } = await adsFor(g.admin, g.conn.id);
    const login = via ? digits(via) : null;
    const c = await readCustomer(ads, customerId, login);
    if (!c) return { ok: false, message: "Couldn't read that account." };
    const actions = await readSigmereActions(ads, customerId, login);
    const config: AdsConfig = { customer_id: digits(customerId), login_customer_id: login, name: c.descriptiveName ?? "", currency: c.currencyCode ?? g.site.currency, time_zone: c.timeZone, auto_tagging: !!c.autoTaggingEnabled, actions, uploads_enabled: false };
    await g.admin.from("connections").update({ status: "active", external_account_id: config.customer_id, config, last_error: null, last_sync_at: null }).eq("id", g.conn.id);
    await g.admin.from("changes").insert({ site_id: siteId, actor: "user", approved_by: g.user.id, kind: "connection", summary: `Linked Google Ads account ${c.descriptiveName ?? customerId} for reading spend, clicks and keywords.`, after: { customer_id: config.customer_id } });
    return done(siteId, "Linked. Spend, keywords and clicks load on the next sync (or press Sync now).");
  } catch (e) { return fail(e); }
}

/**
 * The owner's approval to send results back: creates "Sigmere · Lead / Booked / Won" conversion actions
 * (if missing) and turns uploads on. Logged with before/after; "Stop sending" undoes it.
 */
export async function approveResultsBack(siteId: string): Promise<Result> {
  const g = await guard(siteId);
  if (!g?.conn?.config.customer_id) return denied;
  try {
    const { ads } = await adsFor(g.admin, g.conn.id);
    const cfg = g.conn.config;
    const before = cfg.actions ?? {};
    const actions = await createSigmereActions(ads, cfg.customer_id!, cfg.login_customer_id ?? null, cfg.currency ?? g.site.currency);
    if (!actions.lead || !actions.booked || !actions.won) return { ok: false, message: "Google didn't create all three conversion actions. Check the account allows it." };
    await g.admin.from("connections").update({ config: { ...cfg, actions, uploads_enabled: true } }).eq("id", g.conn.id);
    await g.admin.from("changes").insert({ site_id: siteId, actor: "user", approved_by: g.user.id, kind: "google_ads_conversions",
      summary: "Created Sigmere conversion actions in Google Ads and started sending leads, booked jobs and won jobs back.", before: { actions: before, uploads_enabled: !!cfg.uploads_enabled }, after: { actions, uploads_enabled: true } });
    return done(siteId, "Approved. Results go to Google within the hour of each stage.");
  } catch (e) { return fail(e); }
}

export async function stopResultsBack(siteId: string): Promise<Result> {
  const g = await guard(siteId);
  if (!g?.conn) return denied;
  await g.admin.from("connections").update({ config: { ...g.conn.config, uploads_enabled: false } }).eq("id", g.conn.id);
  await g.admin.from("changes").insert({ site_id: siteId, actor: "user", approved_by: g.user.id, kind: "google_ads_conversions", summary: "Stopped sending results to Google Ads (the conversion actions stay; nothing already sent is removed).", before: { uploads_enabled: true }, after: { uploads_enabled: false } });
  return done(siteId, "Stopped. Nothing new will be sent.");
}

/** Turns on Google Ads auto-tagging (so each ad click carries a gclid). Owner approval; logged; reversible. */
export async function setAutoTaggingOn(siteId: string, on = true): Promise<Result> {
  const g = await guard(siteId);
  if (!g?.conn?.config.customer_id) return denied;
  try {
    const { ads } = await adsFor(g.admin, g.conn.id);
    const cfg = g.conn.config;
    if (on) await setAutoTagging(ads, cfg.customer_id!, cfg.login_customer_id ?? null);
    else await ads.mutateAs(cfg.customer_id!, cfg.login_customer_id ?? null, "/customers:mutate", { customerOperation: { update: { resourceName: `customers/${cfg.customer_id}`, autoTaggingEnabled: false }, updateMask: "autoTaggingEnabled" } });
    await g.admin.from("connections").update({ config: { ...cfg, auto_tagging: on } }).eq("id", g.conn.id);
    await g.admin.from("changes").insert({ site_id: siteId, actor: "user", approved_by: g.user.id, kind: "google_ads_setting", summary: `Turned Google Ads auto-tagging ${on ? "on" : "off"}.`, before: { auto_tagging: !on }, after: { auto_tagging: on } });
    return done(siteId, on ? "Auto-tagging is on." : "Auto-tagging is off again.");
  } catch (e) { return fail(e); }
}

export async function syncNow(siteId: string): Promise<Result> {
  const g = await guard(siteId);
  if (!g) return denied;
  if (g.conn?.last_sync_at && Date.now() - Date.parse(g.conn.last_sync_at) < 120_000) return { ok: false, message: "Synced moments ago. Try again in 2 minutes." };
  const report = await runLoopJob(g.admin, { siteId, deadlineMs: 45_000 });
  const errs = Object.values(report).map((r) => (r as { error?: string }).error).filter(Boolean);
  revalidatePath(`/${siteId}`, "layout");
  return errs.length ? { ok: false, message: errs.join(" · ") } : { ok: true, message: "Synced." };
}

export async function disconnect(siteId: string, provider: "google_ads" | "ghl"): Promise<Result> {
  const g = await guard(siteId);
  if (!g) return denied;
  const { data: c } = await g.admin.from("connections").select("id").eq("site_id", siteId).eq("provider", provider).maybeSingle();
  if (!c) return done(siteId, "Already disconnected.");
  await g.admin.rpc("drop_connection_secret", { p_connection: c.id });
  await g.admin.from("connections").delete().eq("id", c.id);
  await g.admin.from("changes").insert({ site_id: siteId, actor: "user", approved_by: g.user.id, kind: "connection", summary: `Disconnected ${provider === "ghl" ? "GoHighLevel" : "Google Ads"} and deleted the saved access.`, before: { provider } });
  return done(siteId, "Disconnected. Saved access deleted. Data already synced stays.");
}

/** GoHighLevel: a Private Integration token (Opportunities + Contacts + Locations read) and the location id. */
export async function connectGhl(siteId: string, _prev: Result | null, form: FormData): Promise<Result> {
  const g = await guard(siteId);
  if (!g) return denied;
  const token = String(form.get("token") ?? "").trim();
  const location = String(form.get("location") ?? "").trim();
  if (!/^[\w-]{10,}$/.test(location) || token.length < 20) return { ok: false, message: "Paste the token and the location id from GoHighLevel." };
  try {
    const name = await verifyGhl(token, location);
    const { data: c, error } = await g.admin.from("connections").upsert(
      { workspace_id: g.site.workspace_id, site_id: siteId, provider: "ghl", status: "active", external_account_id: location, config: { location_name: name }, connected_by: g.user.id, last_error: null, last_sync_at: null },
      { onConflict: "site_id,provider" },
    ).select("id").single();
    if (error || !c) return { ok: false, message: "Couldn't save the connection." };
    await g.admin.rpc("store_connection_secret", { p_connection: c.id, p_secret: token });
    await g.admin.from("changes").insert({ site_id: siteId, actor: "user", approved_by: g.user.id, kind: "connection", summary: `Connected GoHighLevel${name ? ` (${name})` : ""} to read which leads booked and paid.`, after: { provider: "ghl", location } });
    return done(siteId, `Connected${name ? ` to ${name}` : ""}. Outcomes load on the next sync.`);
  } catch (e) { return fail(e); }
}

export async function setOwnerEmails(siteId: string, on: boolean): Promise<Result> {
  const g = await guard(siteId);
  if (!g) return denied;
  await g.admin.from("sites").update({ outcome_emails: on }).eq("id", siteId);
  return done(siteId, on ? "On. You'll get one short email per lead, a day after it comes in." : "Off.");
}

/** Lead inbox: a private address to copy website form notifications to. Ground truth for the accuracy check. */
export async function createInbox(siteId: string): Promise<Result> {
  const g = await guard(siteId);
  if (!g) return denied;
  if (!INBOX_DOMAIN) return { ok: false, message: "The lead inbox isn't switched on in Sigmere yet (SIGMERE_INBOX_DOMAIN)." };
  const { data: s } = await g.admin.from("sites").select("inbox_token").eq("id", siteId).single();
  if (s?.inbox_token) return done(siteId, "Your address is ready.");
  await g.admin.from("sites").update({ inbox_token: newInboxToken() }).eq("id", siteId);
  await g.admin.from("changes").insert({ site_id: siteId, actor: "user", approved_by: g.user.id, kind: "connection", summary: "Created the lead inbox address for checking lead counts." });
  return done(siteId, "Created. Copy it into your form's notification settings.");
}

export async function setOwnerCounts(siteId: string, on: boolean): Promise<Result> {
  const g = await guard(siteId);
  if (!g) return denied;
  await g.admin.from("sites").update({ owner_counts_on: on }).eq("id", siteId);
  return done(siteId, on ? "On. You'll get one short email each Monday." : "Off.");
}
