/**
 * The accuracy core (docs/DIRECTION.md): is every real lead counted, once, with its source?
 *
 * Ground truth, in order of trust: CRM leads, the lead inbox (form notification emails), the owner's weekly
 * count, and Sigmere's own test leads. Google / Meta counts are comparison only and never ground truth.
 *
 * Pure functions: the app loads the rows, these decide matches, causes, the scorecard and the state.
 */
import { normaliseEmail, normalisePhone, sha256Hex } from "./hash.ts";

export type TruthSource = "crm" | "inbox" | "owner" | "test";
export const TRUST: Record<TruthSource, number> = { crm: 0, inbox: 1, owner: 2, test: 3 };

export interface TruthLead {
  id: string;
  source: TruthSource;
  ts: string;
  kind: string | null; // form | call | booking | chat | null (unknown)
  email_sha256: string | null;
  phone_sha256: string | null;
  sg_vid: string | null;
}

export interface SgLead {
  id: string;
  ts: string;
  kind: string;
  visitor_id: string | null;
  email_sha256: string | null;
  phone_sha256: string | null;
  is_test: boolean;
  is_spam: boolean;
  spam_reason: string | null;
  dedupe_of: string | null;
  channel: string | null; // last touch channel; null = no source found
}

export type MatchMethod = "sg_vid" | "email" | "phone" | "time";
export interface Match {
  truth_id: string;
  lead_id: string | null;
  method: MatchMethod | null;
  /** The matched Sigmere lead was thrown out as spam or merged as a duplicate. Counts as a miss. */
  discarded: "spam" | "duplicate" | null;
  /** A CRM contact or inbox email that is one of Sigmere's own test leads (?sg_test=1 on the real form):
   *  proof the test went end to end, never a real lead or a miss. */
  test?: boolean;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** A CRM contact or a notification email can lag the form; a Sigmere lead can't come after it by much. */
const HASH_WINDOW = { before: 2 * DAY, after: 1 * DAY };
/** Without any identity, only a single Sigmere form lead within 10 minutes of the email counts as the same lead. */
const TIME_WINDOW = 10 * MIN;

/**
 * Collapse the same person reported by two truth sources (CRM and inbox) within a day into one ground-truth lead.
 * The most trusted source is kept. Owner counts are totals, not leads, and never come through here.
 */
export function dedupeTruth(truth: TruthLead[]): { kept: TruthLead[]; sameAs: Map<string, string> } {
  const sorted = [...truth].sort((a, b) => TRUST[a.source] - TRUST[b.source] || Date.parse(a.ts) - Date.parse(b.ts));
  const kept: TruthLead[] = [];
  const sameAs = new Map<string, string>();
  for (const t of sorted) {
    const twin = kept.find(
      (k) =>
        k.source !== t.source &&
        Math.abs(Date.parse(k.ts) - Date.parse(t.ts)) <= DAY &&
        ((t.sg_vid && k.sg_vid === t.sg_vid) || (t.email_sha256 && k.email_sha256 === t.email_sha256) || (t.phone_sha256 && k.phone_sha256 === t.phone_sha256)),
    );
    if (twin) sameAs.set(t.id, twin.id);
    else kept.push(t);
  }
  return { kept, sameAs };
}

/**
 * Match each ground-truth lead to the Sigmere lead it is. Strongest evidence first: the visitor id carried on
 * the form (sg_vid), then the email hash, then the phone hash, then (only when the truth has no identity at all)
 * a single unclaimed form lead within 10 minutes. Each Sigmere lead answers for one truth lead per source.
 */
export function reconcile(truth: TruthLead[], leads: SgLead[]): Match[] {
  const claimed = new Map<string, Set<string>>(); // source -> lead ids
  const take = (src: string, id: string) => {
    const s = claimed.get(src) ?? new Set<string>();
    s.add(id);
    claimed.set(src, s);
  };
  const free = (src: string, l: SgLead) => !claimed.get(src)?.has(l.id);
  const byId = new Map(leads.map((l) => [l.id, l]));
  const out: Match[] = [];

  const ordered = [...truth].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  for (const t of ordered) {
    const tt = Date.parse(t.ts);
    const pool = leads.filter((l) => (t.source === "test") === l.is_test);
    const inHashWindow = (l: SgLead) => {
      const d = Date.parse(l.ts) - tt;
      return d >= -HASH_WINDOW.before && d <= HASH_WINDOW.after;
    };
    // prefer a counted lead over one that was thrown out, then the closest in time
    const best = (c: SgLead[]) =>
      c.sort((a, b) => rankKept(a) - rankKept(b) || Math.abs(Date.parse(a.ts) - tt) - Math.abs(Date.parse(b.ts) - tt))[0];

    let hit: SgLead | undefined;
    let method: MatchMethod | null = null;
    const tries: [MatchMethod, (l: SgLead) => boolean][] = [
      ["sg_vid", (l) => !!t.sg_vid && l.visitor_id === t.sg_vid],
      ["email", (l) => !!t.email_sha256 && l.email_sha256 === t.email_sha256],
      ["phone", (l) => !!t.phone_sha256 && l.phone_sha256 === t.phone_sha256],
    ];
    for (const [m, f] of tries) {
      hit = best(pool.filter((l) => free(t.source, l) && inHashWindow(l) && f(l)));
      if (hit) { method = m; break; }
    }
    // Not a real lead? It may be a test lead sent through the real form, reaching the CRM or inbox.
    if (!hit && t.source !== "test") {
      const tests = leads.filter((l) => l.is_test && free(t.source, l) && inHashWindow(l));
      for (const [m, f] of tries) {
        hit = best(tests.filter(f));
        if (hit) { method = m; break; }
      }
      if (hit) {
        take(t.source, hit.id);
        out.push({ truth_id: t.id, lead_id: hit.id, method, discarded: null, test: true });
        continue;
      }
    }
    if (!hit && !t.sg_vid && !t.email_sha256 && !t.phone_sha256) {
      const near = pool.filter(
        (l) => free(t.source, l) && !l.email_sha256 && !l.phone_sha256 && (t.kind == null || t.kind === l.kind) && Math.abs(Date.parse(l.ts) - tt) <= TIME_WINDOW,
      );
      if (near.length === 1) { hit = near[0]; method = "time"; }
    }
    if (hit) take(t.source, hit.id);
    const root = hit?.dedupe_of ? byId.get(hit.dedupe_of) : undefined;
    out.push({
      truth_id: t.id,
      lead_id: hit?.id ?? null,
      method,
      // a lead merged into another counted lead was still counted once; only spam (or a merge into spam) is a miss
      discarded: !hit ? null : hit.is_spam || root?.is_spam ? "spam" : hit.dedupe_of && !root ? "duplicate" : null,
    });
  }
  return out;
}

const rankKept = (l: SgLead) => (l.is_spam ? 2 : l.dedupe_of ? 1 : 0);

// ---------------------------------------------------------------------------
// Why a lead was missed (the missed-lead log)
// ---------------------------------------------------------------------------
export type MissCause =
  | "tag_not_installed"
  | "call_not_tracked"
  | "visitor_not_seen"
  | "form_not_seen"
  | "submit_not_captured"
  | "marked_spam"
  | "merged_as_duplicate";

export interface MissContext {
  tagLiveAt: boolean; // the tag had been seen on the site by the time of the lead
  kind: string | null;
  visitorSeen: boolean; // the truth lead's sg_vid is a visitor Sigmere knows
  formEvents: boolean; // that visitor started or submitted a form around then
  consentDenied: boolean; // that visitor (or the site's visitors then) refused tracking
  discarded: "spam" | "duplicate" | null;
}

export const CAUSE_TEXT: Record<MissCause, { title: string; detail: string }> = {
  tag_not_installed: { title: "Tag wasn't on the site yet", detail: "This lead came in before the Sigmere tag was seen on the site." },
  call_not_tracked: { title: "Phone call not tracked", detail: "Calls are only counted from taps on the number on your site. Calls from your Google listing or a printed number aren't seen." },
  visitor_not_seen: { title: "Visit not seen", detail: "No Sigmere visit matches this lead. Usually an ad blocker, a refused cookie banner, or a lead that didn't come through the website." },
  form_not_seen: { title: "Form not seen", detail: "The visit was seen but the form wasn't. It may sit in a frame or a separate booking tool the tag can't reach." },
  submit_not_captured: { title: "Form send not captured", detail: "The visitor started the form but the send wasn't recorded. Often a form that sends without reloading the page." },
  marked_spam: { title: "Counted as spam by mistake", detail: "Sigmere saw this lead but marked it as spam. It's a real lead." },
  merged_as_duplicate: { title: "Merged as a duplicate by mistake", detail: "Sigmere saw this lead but merged it into another one." },
};

export function missCause(c: MissContext): MissCause {
  if (c.discarded === "spam") return "marked_spam";
  if (c.discarded === "duplicate") return "merged_as_duplicate";
  if (!c.tagLiveAt) return "tag_not_installed";
  if (c.kind === "call") return "call_not_tracked";
  if (!c.visitorSeen) return "visitor_not_seen";
  if (c.formEvents) return "submit_not_captured";
  return "form_not_seen";
}

// ---------------------------------------------------------------------------
// Scorecard (14-day rolling, per site, once a day)
// ---------------------------------------------------------------------------
export const TARGETS = { captured: 0.95, sourced: 0.9, duplicates: 0.01, spamThrough: 0.02, testMaxAgeDays: 7 } as const;
export const WINDOW_DAYS = 14;
/** Fewer ground-truth leads than this in the window: not enough to say anything. */
export const MIN_TRUTH = 5;

export interface Scorecard {
  window_days: number;
  truth: number; // ground-truth leads (after collapsing CRM + inbox twins)
  captured: number; // of those, counted by Sigmere (not thrown out)
  by_source: Partial<Record<TruthSource, { truth: number; captured: number }>>;
  owner: { weeks: number; said: number; counted: number } | null; // owner's weekly totals vs Sigmere's, when no per-lead truth
  leads: number; // Sigmere real leads (not test/spam/merged)
  sourced: number; // of those, with a known source
  duplicates: number; // real leads that are the same person as an earlier real lead
  spam_through: number; // leads counted, later marked spam by the owner
  test_last_ok: string | null;
  test_last_fail: string | null;
  sessions: number;
  unmeasurable_sessions: number; // visits where the visitor refused tracking
  rates: {
    captured: number | null;
    sourced: number | null;
    duplicates: number | null;
    spam_through: number | null;
    unmeasurable: number | null;
  };
  checks: Record<"captured" | "sourced" | "duplicates" | "spam_through" | "test", boolean | null>; // null = not enough data
}

export interface OwnerWeek {
  week_start: string;
  said: number; // owner's answer
  counted: number; // Sigmere's real leads that week
}

export function scorecard(p: {
  truth: TruthLead[];
  matches: Match[];
  leads: SgLead[];
  ownerWeeks: OwnerWeek[];
  tests: { ran_at: string; ok: boolean }[];
  sessions: number;
  unmeasurableSessions: number;
  now: Date;
}): Scorecard {
  const real = p.leads.filter((l) => !l.is_test && !l.is_spam && !l.dedupe_of);
  const m = new Map(p.matches.map((x) => [x.truth_id, x]));
  const { kept } = dedupeTruth(p.truth.filter((t) => t.source !== "test" && t.source !== "owner" && !m.get(t.id)?.test));
  const ok = (t: TruthLead) => {
    const x = m.get(t.id);
    return !!x?.lead_id && !x.discarded;
  };
  const by_source: Scorecard["by_source"] = {};
  for (const t of kept) {
    const s = (by_source[t.source] ??= { truth: 0, captured: 0 });
    s.truth++;
    if (ok(t)) s.captured++;
  }
  let truthN = kept.length;
  let capturedN = kept.filter(ok).length;
  // No per-lead truth: the owner's weekly totals stand in (counted beyond what they said isn't extra credit)
  let owner: Scorecard["owner"] = null;
  if (!truthN && p.ownerWeeks.length) {
    const said = p.ownerWeeks.reduce((a, w) => a + w.said, 0);
    const counted = p.ownerWeeks.reduce((a, w) => a + Math.min(w.counted, w.said), 0);
    owner = { weeks: p.ownerWeeks.length, said, counted };
    truthN = said;
    capturedN = counted;
  }

  const duplicates = countDuplicates(real, p.matches);
  const spamThrough = p.leads.filter((l) => !l.is_test && l.is_spam && l.spam_reason === "marked by owner").length;
  const sourced = real.filter((l) => l.channel && l.channel !== "other").length;
  const testOk = p.tests.filter((t) => t.ok).map((t) => t.ran_at).sort().at(-1) ?? null;
  const testFail = p.tests.filter((t) => !t.ok).map((t) => t.ran_at).sort().at(-1) ?? null;
  const testFresh = !!testOk && p.now.getTime() - Date.parse(testOk) <= TARGETS.testMaxAgeDays * DAY && (!testFail || testFail <= testOk);

  const rate = (a: number, b: number) => (b > 0 ? a / b : null);
  const counted = real.length + spamThrough;
  const rates = {
    captured: rate(capturedN, truthN),
    sourced: rate(sourced, real.length),
    duplicates: rate(duplicates, real.length),
    spam_through: rate(spamThrough, counted),
    unmeasurable: rate(p.unmeasurableSessions, p.sessions),
  };
  const enoughTruth = truthN >= MIN_TRUTH;
  const enoughLeads = real.length >= MIN_TRUTH;
  return {
    window_days: WINDOW_DAYS,
    truth: truthN,
    captured: capturedN,
    by_source,
    owner,
    leads: real.length,
    sourced,
    duplicates,
    spam_through: spamThrough,
    test_last_ok: testOk,
    test_last_fail: testFail,
    sessions: p.sessions,
    unmeasurable_sessions: p.unmeasurableSessions,
    rates,
    checks: {
      captured: enoughTruth ? rates.captured! >= TARGETS.captured : null,
      sourced: enoughLeads ? rates.sourced! >= TARGETS.sourced : null,
      duplicates: enoughLeads ? rates.duplicates! < TARGETS.duplicates : null,
      spam_through: enoughLeads ? rates.spam_through! < TARGETS.spamThrough : null,
      test: p.tests.length ? testFresh : null,
    },
  };
}

/**
 * Real leads that are the same person as an earlier real lead within 7 days: same visitor, same email or phone
 * hash, or matched by the same ground-truth lead.
 */
export function countDuplicates(real: SgLead[], matches: Match[] = []): number {
  const sorted = [...real].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  const truthOf = new Map<string, string>();
  for (const m of matches) if (m.lead_id) truthOf.set(m.lead_id, m.truth_id);
  let n = 0;
  for (let i = 0; i < sorted.length; i++) {
    const l = sorted[i]!;
    const t = Date.parse(l.ts);
    for (let j = i - 1; j >= 0; j--) {
      const e = sorted[j]!;
      if (t - Date.parse(e.ts) > 7 * DAY) break;
      const same =
        (l.visitor_id && e.visitor_id === l.visitor_id && t - Date.parse(e.ts) <= DAY) ||
        (l.email_sha256 && e.email_sha256 === l.email_sha256) ||
        (l.phone_sha256 && e.phone_sha256 === l.phone_sha256) ||
        (truthOf.has(l.id) && truthOf.get(e.id) === truthOf.get(l.id));
      if (same) { n++; break; }
    }
  }
  return n;
}

// ---------------------------------------------------------------------------
// State: checking → accurate → degraded, and the gate for AI actions, Autopilot and conversion uploads
// ---------------------------------------------------------------------------
export type AccuracyState = "checking" | "accurate" | "degraded";

export interface DayState {
  day: string; // YYYY-MM-DD
  state: AccuracyState;
}

/** All targets with enough data met? null = not enough data to say (some target unknown). */
export function meetsTargets(s: Scorecard): boolean | null {
  const c = s.checks;
  if (c.captured === false || c.sourced === false || c.duplicates === false || c.spam_through === false || c.test === false) return false;
  if (c.captured == null) return null; // capture is the one measure accuracy can't be claimed without
  return true;
}

/**
 * Today's state, from the scorecard and the days before it.
 * - accurate: targets met today, and on each of the 13 days before (14 days held), with ground truth all along
 * - degraded: was accurate, now a target is missed (stays degraded until 14 days are held again)
 * - checking: everything else (under 14 days, not enough ground truth, or never yet accurate)
 */
export function nextState(today: Scorecard, history: { day: string; state: AccuracyState; met: boolean | null }[]): AccuracyState {
  const met = meetsTargets(today);
  const prev = history.at(-1)?.state ?? "checking";
  const recent = history.slice(-(WINDOW_DAYS - 1));
  const held = met === true && recent.length === WINDOW_DAYS - 1 && recent.every((h) => h.met === true);
  if (held) return "accurate";
  if (met === false && (prev === "accurate" || prev === "degraded")) return "degraded";
  if (met === true && prev === "accurate") return "accurate";
  if (prev === "degraded") return "degraded";
  return "checking";
}

/** Degraded for under 48 hours still lets actions through; after that, nothing until accurate again. */
export const DEGRADED_GRACE_HOURS = 48;
export function gateOpen(state: AccuracyState | null | undefined, degradedSince: string | null | undefined, now: Date): boolean {
  if (state === "accurate") return true;
  if (state === "degraded" && degradedSince) return now.getTime() - Date.parse(degradedSince) < DEGRADED_GRACE_HOURS * HOUR;
  return false;
}

/** The header badge line. Never says "Accurate" unless it is. */
export function badgeText(state: AccuracyState | null | undefined, s: Pick<Scorecard, "rates" | "truth"> | null): string {
  const pct = s?.rates.captured != null ? `${Math.floor(s.rates.captured * 100)}%` : null;
  if (state === "accurate") return "Accurate ✓";
  if (state === "degraded") return pct ? `Accuracy slipped · ${pct} of leads captured` : "Accuracy slipped";
  if (pct && s && s.truth > 0) return `Checking accuracy · ${pct} of leads captured so far`;
  return "Checking accuracy · needs a source of real leads";
}

// ---------------------------------------------------------------------------
// Lead inbox: read a form-notification email down to hashes, never keeping the text
// ---------------------------------------------------------------------------
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?:\+?1[\s.-]?)?\(?\b[2-9]\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
const SG_VID_RE = /sg_vid["'\s:=>-]{1,8}([A-Za-z0-9_-]{8,64})/i;
const NOT_A_LEAD = /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|wordpress|notifications?|forms?|support|info|bounce)/i;

export interface ParsedInboxEmail {
  kind: "lead" | "forwarding_confirmation" | "ignored";
  email_sha256: string | null;
  phone_sha256: string | null;
  sg_vid: string | null;
  confirm: { code: string | null; link: string | null } | null; // Gmail / Outlook forwarding confirmation
  reason?: string;
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#64;/g, "@")
    .replace(/[ \t]+/g, " ");
}

/**
 * A notification email from a website form → the lead's hashed email/phone and the visitor id, if present.
 * Addresses of the site itself, the sender and the mail system are not the lead. The text is never stored.
 */
export async function parseInboxEmail(m: { from: string; to: string[]; subject: string; text?: string | null; html?: string | null; siteDomain: string }): Promise<ParsedInboxEmail> {
  const body = `${m.text ?? ""}\n${m.html ? htmlToText(m.html) : ""}`;
  const none = { email_sha256: null, phone_sha256: null, sg_vid: null, confirm: null };
  if (/forwarding confirmation|confirm.*forward|verify.*forward|forwarding.*verif/i.test(`${m.subject}\n${body.slice(0, 600)}`)) {
    const code = body.match(/confirmation code:?\s*(\d{6,12})/i)?.[1] ?? null;
    // only exact Google / Microsoft hosts: this text comes from an email anyone could send to the address
    const link = body.match(/https:\/\/(?:mail-settings\.google\.com|mail\.google\.com|isolated\.mail\.google\.com|outlook\.live\.com|outlook\.office\.com|account\.live\.com)\/[^\s"'<>)]+/i)?.[0] ?? null;
    return { kind: "forwarding_confirmation", ...none, confirm: { code, link } };
  }
  const site = m.siteDomain.replace(/^www\./, "").toLowerCase();
  const own = new Set([...m.to, m.from].map((a) => (a.match(EMAIL_RE)?.[0] ?? a).toLowerCase()));
  const emails = [...new Set((body.match(EMAIL_RE) ?? []).map((e) => e.toLowerCase()))].filter((e) => {
    const [local, domain = ""] = e.split("@") as [string, string];
    if (own.has(e)) return false;
    if (domain === site || domain.endsWith(`.${site}`)) return false;
    if (/(^|\.)(sigmere\.com|resend\.app|resend\.dev|sentry\.io|wordpress\.com|wpforms\.com|wix\.com|squarespace\.com|godaddy\.com|example\.com)$/.test(domain)) return false;
    return !NOT_A_LEAD.test(local);
  });
  const phones = [...new Set((body.replace(EMAIL_RE, " ").match(PHONE_RE) ?? []).map((p) => normalisePhone(p)).filter((p): p is string => !!p))];
  const sg_vid = body.match(SG_VID_RE)?.[1] ?? null;
  const e = emails[0] ? normaliseEmail(emails[0]) : null;
  const p = phones[0] ?? null;
  if (!e && !p && !sg_vid && !/(new|form|lead|enquiry|inquiry|submission|contact|booking|request|message)/i.test(m.subject))
    return { kind: "ignored", ...none, reason: "No lead details and the subject doesn't look like a form notification." };
  return {
    kind: "lead",
    email_sha256: e ? await sha256Hex(e) : null,
    phone_sha256: p ? await sha256Hex(p) : null,
    sg_vid,
    confirm: null,
  };
}

// ---------------------------------------------------------------------------
// CRM: which GoHighLevel contacts are website leads
// ---------------------------------------------------------------------------
export interface CrmContact {
  id: string;
  dateAdded?: string | null;
  source?: string | null;
  type?: string | null;
  attributionSource?: { medium?: string | null; url?: string | null; sessionSource?: string | null } | null;
  lastAttributionSource?: { medium?: string | null; url?: string | null } | null;
}

const WEB_MEDIUM = /^(form|survey|calendar|chat[_ ]?widget|webchat|website|funnel|booking)/i;
const WEB_SOURCE = /\b(form|survey|website|web site|chat widget|webchat|calendar|booking|funnel|landing page)\b/i;

/**
 * Website-sourced? Only those count as ground truth for website leads. A contact typed in by hand, imported,
 * or from a phone call or a Facebook lead form isn't one. kind is the best guess at what the lead did.
 */
export function crmWebsiteLead(c: CrmContact, siteDomain: string): { web: boolean; kind: string | null } {
  const site = siteDomain.replace(/^www\./, "").toLowerCase();
  const a = c.attributionSource ?? c.lastAttributionSource ?? null;
  const url = (a?.url ?? "").toLowerCase();
  const medium = a?.medium ?? "";
  const src = c.source ?? "";
  const onSite = !!url && (() => {
    try {
      const h = new URL(url.startsWith("http") ? url : `https://${url}`).hostname.replace(/^www\./, "");
      return h === site || h.endsWith(`.${site}`);
    } catch {
      return false;
    }
  })();
  const web = onSite || WEB_MEDIUM.test(medium) || WEB_SOURCE.test(src);
  if (/facebook|instagram|lead ?ad|import|manual|csv|zapier|api/i.test(`${medium} ${src}`) && !onSite) return { web: false, kind: null };
  const k = `${medium} ${src}`.toLowerCase();
  const kind = /calendar|booking/.test(k) ? "booking" : /chat/.test(k) ? "chat" : web ? "form" : null;
  return { web, kind };
}

/** ISO week start (Monday) of a day, in YYYY-MM-DD. */
export function weekStart(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Webhook signatures (Resend inbound)
// ---------------------------------------------------------------------------
/**
 * Resend webhooks are signed the Svix way: HMAC-SHA256 over "id.timestamp.body" with the base64 secret after
 * "whsec_", sent as one or more "v1,<base64>" in svix-signature. Timestamps over 5 minutes old are refused.
 */
export async function verifySvix(secret: string, headers: Headers, body: string, now = Date.now()): Promise<boolean> {
  const id = headers.get("svix-id"), ts = headers.get("svix-timestamp"), sig = headers.get("svix-signature");
  if (!id || !ts || !sig || !/^\d+$/.test(ts)) return false;
  if (Math.abs(now / 1000 - Number(ts)) > 300) return false;
  const key = Uint8Array.from(atob(secret.replace(/^whsec_/, "")), (c) => c.charCodeAt(0));
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${id}.${ts}.${body}`)));
  const expected = btoa(String.fromCharCode(...mac));
  return sig.split(" ").some((p) => {
    const [v, s] = p.split(",");
    if (v !== "v1" || !s || s.length !== expected.length) return false;
    let d = 0;
    for (let i = 0; i < s.length; i++) d |= s.charCodeAt(i) ^ expected.charCodeAt(i);
    return d === 0;
  });
}

