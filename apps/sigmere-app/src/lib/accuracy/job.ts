import "server-only";
import type { SupabaseClient } from "@/lib/loop/types";
import {
  CAUSE_TEXT, WINDOW_DAYS, badgeText, dedupeTruth, meetsTargets, missCause, nextState, reconcile, scorecard, weekStart,
  type AccuracyState, type OwnerWeek, type SgLead, type TruthLead,
} from "@hntn/sigmere/accuracy";
import { newAskToken, escapeHtml } from "@hntn/sigmere/outcomes";
import { pullCrmTruth } from "./crm";
import { runTestLead } from "./test-lead";
import { ownerEmails, sendEmail } from "@/lib/loop/asks";

const DAY = 86_400_000;
/** Ground truth younger than this isn't judged yet: the lead may still be on its way in. */
const SETTLE_MS = 2 * 3_600_000;
const APP = process.env.NEXT_PUBLIC_APP_URL ?? "https://app.sigmere.com";

const dayIn = (d: Date, tz: string) => {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
};

interface Site { id: string; workspace_id: string; domain: string; site_key: string; status: string; timezone: string; accuracy_state: AccuracyState; accuracy_degraded_since: string | null; owner_counts_on: boolean }

/** Hourly (pg_cron → /api/jobs/accuracy). Each step is per site and can't stop the others. */
export async function runAccuracyJob(admin: SupabaseClient, opts: { siteId?: string; deadlineMs?: number; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const deadline = Date.now() + (opts.deadlineMs ?? 50_000);
  let q = admin.from("sites").select("id, workspace_id, domain, site_key, status, timezone, accuracy_state, accuracy_degraded_since, owner_counts_on");
  if (opts.siteId) q = q.eq("id", opts.siteId);
  const { data: sites } = await q;
  const report: Record<string, unknown> = {};
  for (const site of (sites ?? []) as Site[]) {
    if (Date.now() > deadline) break;
    const r: Record<string, unknown> = {};
    const step = async (name: string, f: () => Promise<unknown>) => {
      try { r[name] = await f(); } catch (e) { r[name] = { error: (e as Error).message.slice(0, 200) }; }
    };
    await step("crm", () => crmTruth(admin, site, now));
    if (site.status === "live") await step("test", () => weeklyTest(admin, site, now));
    await step("score", () => reconcileAndScore(admin, site, now));
    if (site.owner_counts_on) await step("owner_count", () => weeklyOwnerCount(admin, site, now));
    report[site.domain] = r;
  }
  return report;
}

async function crmTruth(admin: SupabaseClient, site: Site, now: Date) {
  const { data: c } = await admin.from("connections").select("id, site_id, external_account_id, config").eq("site_id", site.id).eq("provider", "ghl").eq("status", "active").maybeSingle();
  if (!c) return null;
  const { data: token } = await admin.rpc("read_connection_secret", { p_connection: c.id });
  if (!token) throw new Error("GoHighLevel token missing. Reconnect.");
  return pullCrmTruth(admin, c as Parameters<typeof pullCrmTruth>[1], token as string, site, now);
}

async function weeklyTest(admin: SupabaseClient, site: Site, now: Date) {
  const { data: last } = await admin.from("accuracy_tests").select("ran_at").eq("site_id", site.id).order("ran_at", { ascending: false }).limit(1).maybeSingle();
  if (last && now.getTime() - Date.parse(last.ran_at as string) < 7 * DAY - 3_600_000) return null;
  return runTestLead(admin, site, "auto");
}

export async function reconcileAndScore(admin: SupabaseClient, site: Site, now: Date) {
  const since = new Date(now.getTime() - 30 * DAY);
  const [{ data: truthRows }, { data: leadRows, error: le }] = await Promise.all([
    admin.from("truth_leads").select("id, source, ts, kind, email_sha256, phone_sha256, sg_vid, matched_lead_id, match_method, same_as").eq("site_id", site.id).gte("ts", since.toISOString()),
    admin.rpc("accuracy_leads", { p_site: site.id, p_since: new Date(since.getTime() - 2 * DAY).toISOString() }),
  ]);
  if (le) throw new Error(`accuracy_leads: ${le.message}`);
  const truth = (truthRows ?? []) as (TruthLead & { matched_lead_id: string | null; match_method: string | null; same_as: string | null })[];
  const leads = (leadRows ?? []) as SgLead[];

  // 1. Match, and remember it on each ground-truth row
  const judged = truth.filter((t) => t.source !== "test");
  const matches = reconcile(judged, leads);
  const { kept, sameAs } = dedupeTruth(judged);
  const keptIds = new Set(kept.map((k) => k.id));
  for (const m of matches) {
    const t = truth.find((x) => x.id === m.truth_id)!;
    const same = sameAs.get(t.id) ?? null;
    if (t.matched_lead_id !== m.lead_id || t.match_method !== m.method || t.same_as !== same) {
      await admin.from("truth_leads").update({ matched_lead_id: m.lead_id, match_method: m.method, same_as: same, reconciled_at: now.toISOString() }).eq("id", t.id);
      // a test lead sent through the real form reached the CRM / inbox and was matched: the end-to-end test passed
      if (m.test && t.matched_lead_id !== m.lead_id) {
        const via = t.source === "inbox" ? "the form's notification email reached the lead inbox" : "it reached your CRM";
        await admin.from("accuracy_tests").insert({ site_id: site.id, ok: true, trigger: "manual", ran_at: t.ts,
          detail: `Test lead went end to end: sent through your website form, ${via}, and Sigmere matched it to its own count (by ${m.method === "sg_vid" ? "visitor id" : m.method}).` });
      }
    }
  }

  // 2. Missed-lead log: settled ground truth that Sigmere didn't count (or threw out)
  const { data: missedRows } = await admin.from("missed_leads").select("id, truth_lead_id, status").eq("site_id", site.id).gte("ts", since.toISOString());
  const missedBy = new Map((missedRows ?? []).map((m) => [m.truth_lead_id as string, m]));
  let opened = 0;
  for (const m of matches) {
    const t = truth.find((x) => x.id === m.truth_id)!;
    const counted = !!m.lead_id && !m.discarded;
    const existing = missedBy.get(t.id);
    if (counted || !keptIds.has(t.id)) {
      if (existing) await admin.from("missed_leads").delete().eq("id", existing.id as string);
      continue;
    }
    if (existing || now.getTime() - Date.parse(t.ts) < SETTLE_MS) continue;
    const { data: ctx } = await admin.rpc("miss_context", { p_site: site.id, p_sg_vid: t.sg_vid, p_ts: t.ts });
    const c = (ctx ?? {}) as { tag_live_at?: boolean; visitor_seen?: boolean; form_events?: boolean; consent_denied?: boolean };
    const cause = missCause({ tagLiveAt: !!c.tag_live_at, kind: t.kind, visitorSeen: !!c.visitor_seen, formEvents: !!c.form_events, consentDenied: !!c.consent_denied, discarded: m.discarded });
    await admin.from("missed_leads").insert({ site_id: site.id, truth_lead_id: t.id, ts: t.ts, cause });
    opened++;
  }

  // 3. Scorecard over the last 14 settled days
  const from = now.getTime() - WINDOW_DAYS * DAY;
  const inWin = (ts: string) => Date.parse(ts) >= from && Date.parse(ts) <= now.getTime() - SETTLE_MS;
  const wTruth = judged.filter((t) => inWin(t.ts));
  const wIds = new Set(wTruth.map((t) => t.id));
  const [{ data: tests }, { data: sess }, ownerWeeks] = await Promise.all([
    admin.from("accuracy_tests").select("ran_at, ok").eq("site_id", site.id).gte("ran_at", new Date(from).toISOString()),
    admin.rpc("accuracy_sessions", { p_site: site.id, p_since: new Date(from).toISOString() }),
    answeredWeeks(admin, site, new Date(from)),
  ]);
  const s = (sess ?? {}) as { sessions?: number; unmeasurable?: number };
  const card = scorecard({
    truth: wTruth,
    matches: matches.filter((m) => wIds.has(m.truth_id)),
    leads: leads.filter((l) => inWin(l.ts)),
    ownerWeeks,
    tests: (tests ?? []) as { ran_at: string; ok: boolean }[],
    sessions: Number(s.sessions ?? 0),
    unmeasurableSessions: Number(s.unmeasurable ?? 0),
    now,
  });

  // 4. State, from today's card and the days before it
  const today = dayIn(now, site.timezone);
  const { data: hist } = await admin.from("accuracy_days").select("day, state, met").eq("site_id", site.id).lt("day", today).order("day", { ascending: false }).limit(WINDOW_DAYS - 1);
  const history = ((hist ?? []) as { day: string; state: AccuracyState; met: boolean | null }[]).reverse();
  const state = nextState(card, history);
  const met = meetsTargets(card);
  await admin.from("accuracy_days").upsert({ site_id: site.id, day: today, metrics: card, met, state, computed_at: now.toISOString() }, { onConflict: "site_id,day" });
  const degradedSince = state === "degraded" ? (site.accuracy_state === "degraded" && site.accuracy_degraded_since ? site.accuracy_degraded_since : now.toISOString()) : null;
  if (state !== site.accuracy_state || degradedSince !== site.accuracy_degraded_since)
    await admin.from("sites").update({ accuracy_state: state, accuracy_degraded_since: degradedSince }).eq("id", site.id);
  if (state === "degraded") {
    const misses = Object.entries(card.checks).filter(([, v]) => v === false).map(([k]) => k.replace("_", " "));
    await admin.rpc("open_alert", { p_site: site.id, p_kind: "accuracy_degraded", p_sev: "high", p_title: "Lead counts slipped below target",
      p_detail: `${badgeText(state, card)}. Missed: ${misses.join(", ")}. Sending results to Google Ads pauses after 48 hours. See Tracking → Accuracy.` });
  } else {
    await admin.rpc("resolve_alert", { p_site: site.id, p_kind: "accuracy_degraded" });
  }
  return { truth: card.truth, captured: card.captured, state, met, missed_opened: opened };
}

/** Owner weekly totals in the window, with Sigmere's own count for the same week (in the site's time zone). */
async function answeredWeeks(admin: SupabaseClient, site: Site, from: Date): Promise<OwnerWeek[]> {
  const { data } = await admin.from("owner_counts").select("week_start, said, sigmere_count").eq("site_id", site.id).not("said", "is", null).gte("week_start", dayIn(from, site.timezone));
  return (data ?? []).map((w) => ({ week_start: w.week_start as string, said: w.said as number, counted: w.sigmere_count as number }));
}

/**
 * Mondays: "How many leads came from your website last week?" Off unless the owner turned it on. Skipped when a
 * CRM already gives per-lead ground truth. The count Sigmere shows is its own real-lead count for that week.
 */
async function weeklyOwnerCount(admin: SupabaseClient, site: Site, now: Date) {
  const today = dayIn(now, site.timezone);
  if (new Date(`${today}T12:00:00Z`).getUTCDay() !== 1) return null;
  const { count: crm } = await admin.from("connections").select("id", { count: "exact", head: true }).eq("site_id", site.id).eq("provider", "ghl").eq("status", "active");
  if (crm) return { skipped: "CRM connected" };
  const lastMonday = weekStart(new Date(Date.parse(`${today}T12:00:00Z`) - 7 * DAY).toISOString().slice(0, 10));
  const { data: exists } = await admin.from("owner_counts").select("week_start").eq("site_id", site.id).eq("week_start", lastMonday).maybeSingle();
  if (exists) return null;
  const to = await ownerEmails(admin, site.workspace_id);
  if (!to.length || !process.env.RESEND_API_KEY) return { skipped: "no owner email or RESEND_API_KEY" };
  // the week in UTC bounds is close enough for a weekly total; the email shows the dates
  const wFrom = `${lastMonday}T00:00:00Z`;
  const wTo = new Date(Date.parse(wFrom) + 7 * DAY).toISOString();
  const { count } = await admin.from("leads").select("id", { count: "exact", head: true }).eq("site_id", site.id)
    .eq("is_test", false).eq("is_spam", false).is("dedupe_of", null).gte("ts", wFrom).lt("ts", wTo);
  const n = count ?? 0;
  const { token, hash } = await newAskToken();
  await admin.from("owner_counts").insert({ site_id: site.id, week_start: lastMonday, sigmere_count: n, token_sha256: hash, asked_at: now.toISOString() });
  const link = `${APP}/o/count/${token}`;
  const range = `${fmt(lastMonday)}–${fmt(new Date(Date.parse(wFrom) + 6 * DAY).toISOString().slice(0, 10))}`;
  const subject = `Sigmere counted ${n} website lead${n === 1 ? "" : "s"} last week. Right?`;
  const text = [`Sigmere counted ${n} lead${n === 1 ? "" : "s"} from ${site.domain} (${range}): forms, calls from the site, bookings.`, ``, `Is that right? One tap: ${link}`, ``, `Your answer only checks your own numbers.`].join("\n");
  const btn = (q: string, label: string) => `<a href="${link}?a=${q}" style="display:inline-block;margin:0 8px 8px 0;padding:10px 16px;border-radius:10px;background:#0f172a;color:#fff;text-decoration:none;font:600 15px system-ui">${label}</a>`;
  const html = `<div style="font:15px/1.5 system-ui;color:#0f172a;max-width:520px"><p>Sigmere counted <b>${n}</b> lead${n === 1 ? "" : "s"} from ${escapeHtml(site.domain)} (${range}): forms, calls from the site, bookings. Is that right?</p>
<p>${btn("right", "Yes, that's right")}${btn("more", "I got more")}${btn("fewer", "I got fewer")}</p><p style="color:#64748b;font-size:13px">Your answer only checks your own numbers.</p></div>`;
  for (const addr of to) await sendEmail(addr, { subject, text, html });
  return { asked: to.length, week: lastMonday, counted: n };
}

const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });

export { CAUSE_TEXT };
