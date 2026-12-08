/**
 * Customers (v2 §5–6): every customer is shown as a journey, never as a contact card.
 * Pure helpers: build a visit-by-visit journey from sessions + events, the chips for the
 * Customers list, "started by → closed by", shared credit, gaps between visits and the story sentence.
 * Numbers are always filled in here, never written by a model.
 */
import { pageTypeLabel, typeFromPath } from "./pages.ts";

export const CHANNEL_SHORT: Record<string, string> = {
  google_ads: "Google Ads",
  google_organic: "Google search",
  google_maps: "Google Maps",
  meta_paid: "Meta ad",
  meta_organic: "Facebook / Instagram",
  bing_ads: "Microsoft Ads",
  bing_organic: "Bing search",
  tiktok: "TikTok",
  linkedin: "LinkedIn",
  ai_assistant: "AI assistant",
  email: "Email",
  referral: "Other website",
  direct: "Direct",
  other: "Other",
};
export const channelShort = (c: string | null | undefined) => CHANNEL_SHORT[c ?? "direct"] ?? c ?? "Direct";

/** Paid channels (for "came from your ads"). */
export const PAID_CHANNELS = ["google_ads", "meta_paid", "bing_ads", "tiktok", "linkedin"];

/** Clinics: never show what page a named person read (generic page names only). */
export const HEALTH_SENSITIVE = ["physio", "chiro", "massage", "dental", "medspa", "optometry", "home_care"];
export const isHealthSensitive = (industry: string | null | undefined) => HEALTH_SENSITIVE.includes(industry ?? "");

/** Offline customers (walk-in, referral...) the owner adds so the journey is complete. */
export const OFFLINE_SOURCES = [
  { key: "walk_in", label: "Walk-in", channel: "other" },
  { key: "referral", label: "Referral (word of mouth)", channel: "referral" },
  { key: "repeat", label: "Returning customer", channel: "direct" },
  { key: "phone", label: "Phone call we didn't see", channel: "direct" },
  { key: "other", label: "Other", channel: "other" },
] as const;
export type OfflineSource = (typeof OFFLINE_SOURCES)[number]["key"];

export interface SessionIn {
  id: string;
  visitor_id: string;
  started_at: string;
  ended_at: string | null;
  pages: number;
  engaged_ms: number;
  device: string | null;
  channel: string;
  platform: string | null;
  campaign_id: string | null;
  keyword: string | null;
}
export interface EventIn {
  session_id: string;
  ts: string;
  type: string;
  path: string | null;
  props: Record<string, unknown> | null;
}
export interface PageStep {
  path: string;
  /** "Service", "Pricing"... from page types (owner's word first) */
  type: string | null;
  ms: number | null;
  scroll: number | null;
  did: string[];
}
export interface Visit {
  id: string;
  at: string;
  endAt: string;
  channel: string;
  platform: string | null;
  campaign_id: string | null;
  keyword: string | null;
  device: string | null;
  engagedMs: number;
  pages: PageStep[];
  pageCount: number;
  maxScroll: number | null;
  /** field they stopped at, when they started a form and didn't send it */
  formQuit: string | null;
  /** what they did that counts: "call" | "form" | "booking" | "text" | "email" | null */
  acted: string | null;
  bookingClicked: boolean;
}

const ACT: Record<string, string> = {
  tel_tap: "call", form_submit: "form", booking_confirm: "booking", sms_tap: "text", whatsapp_tap: "text", mailto_tap: "email",
};
const DID: Record<string, string> = {
  tel_tap: "Tapped to call", form_start: "Started a form", form_submit: "Sent the form", booking_click: "Clicked to book",
  booking_confirm: "Booked", sms_tap: "Tapped to text", whatsapp_tap: "Tapped WhatsApp", mailto_tap: "Tapped to email",
  rage_click: "Clicked something that didn't respond", dead_click: "Clicked something that didn't respond",
};
const ACT_RANK = ["booking", "form", "call", "text", "email"];

/**
 * Visits for one visitor, oldest first, with page-by-page steps.
 * `typeOf(path)` resolves a path to its page type (owner's word first); falls back to URL rules.
 */
export function buildVisits(sessions: SessionIn[], events: EventIn[], typeOf: (path: string) => string | null = typeFromPath): Visit[] {
  const bySession = new Map<string, EventIn[]>();
  for (const e of events) (bySession.get(e.session_id) ?? bySession.set(e.session_id, []).get(e.session_id)!).push(e);
  return [...sessions]
    .sort((a, b) => a.started_at.localeCompare(b.started_at))
    .map((s) => {
      const ev = (bySession.get(s.id) ?? []).sort((a, b) => a.ts.localeCompare(b.ts));
      const pages: PageStep[] = [];
      const seenAt: string[] = [];
      let formStarted = false;
      let formSent = false;
      let lastField: string | null = null;
      let acted: string | null = null;
      let bookingClicked = false;
      let maxScroll: number | null = null;
      for (const e of ev) {
        if (e.type === "pageview" && e.path) {
          pages.push({ path: e.path, type: typeOf(e.path), ms: null, scroll: null, did: [] });
          seenAt.push(e.ts);
          continue;
        }
        const cur = pages[pages.length - 1];
        if (e.type === "scroll") {
          const d = Number(e.props?.d);
          if (Number.isFinite(d)) {
            if (cur) cur.scroll = Math.max(cur.scroll ?? 0, d);
            maxScroll = Math.max(maxScroll ?? 0, d);
          }
        } else if (e.type === "form_start") formStarted = true;
        else if (e.type === "form_submit") formSent = true;
        else if (e.type === "form_field_exit" && typeof e.props?.fl === "string") lastField = e.props.fl as string;
        else if (e.type === "booking_click") bookingClicked = true;
        const a = ACT[e.type];
        if (a && (acted === null || ACT_RANK.indexOf(a) < ACT_RANK.indexOf(acted))) acted = a;
        const did = DID[e.type];
        if (cur && did && !cur.did.includes(did)) cur.did.push(did);
      }
      const end = s.ended_at ?? s.started_at;
      // time on a page = until the next page (the last page: until the visit ended, when we know it)
      pages.forEach((p, i) => {
        const t = Date.parse(seenAt[i + 1] ?? end) - Date.parse(seenAt[i]!);
        p.ms = t > 0 ? t : null;
      });
      return {
        id: s.id, at: s.started_at, endAt: end, channel: s.channel ?? "direct", platform: s.platform, campaign_id: s.campaign_id, keyword: s.keyword,
        device: s.device, engagedMs: s.engaged_ms, pages, pageCount: Math.max(s.pages, pages.length), maxScroll,
        formQuit: formStarted && !formSent ? lastField ?? "" : null, acted, bookingClicked,
      };
    });
}

export type ChipTone = "page" | "left" | "ok";
export interface Chip { t: string; tone: ChipTone }

export type Ending =
  | { kind: "lead"; lead: "call" | "form" | "booking" | "chat" | "other"; status: string; offline?: string | null; /** a booking click counted as a lead; the booking itself wasn't seen */ soft?: boolean }
  | { kind: "dropped" };

const LEAD_CHIP: Record<string, string> = { call: "call", form: "form", booking: "booked", chat: "chat", other: "customer" };

/**
 * The Journey Map column: one chip per visit (where it came from), an amber chip where they left
 * (or quit a form), and green chips for the outcome. Long journeys keep the first visit and the last two.
 */
export function journeyChips(visits: Visit[], end: Ending, max = 7): Chip[] {
  const groups: Chip[][] = visits.map((v, i) => {
    const lastVisit = i === visits.length - 1;
    const g: Chip[] = [{ t: channelShort(v.channel), tone: "page" }];
    if (v.formQuit !== null && !(lastVisit && end.kind === "lead" && v.acted === "form")) g.push({ t: v.formQuit ? `form ✕ ${v.formQuit}` : "form ✕", tone: "left" });
    else if (!lastVisit || end.kind === "dropped") {
      if (lastVisit && v.bookingClicked && !v.acted) g.push({ t: "left at booking", tone: "left" });
      else if (!v.acted) g.push({ t: "left", tone: "left" });
    }
    return g;
  });
  const outcome: Chip[] = [];
  if (end.kind === "lead") {
    if (end.offline) outcome.push({ t: "offline", tone: "page" });
    outcome.push(end.soft ? { t: "clicked book", tone: "page" } : { t: LEAD_CHIP[end.lead] ?? "customer", tone: "ok" });
    if (end.status === "won") outcome.push({ t: "paid", tone: "ok" });
    else if (end.status === "showed") outcome.push({ t: "showed", tone: "ok" });
    else if (end.status === "booked" && (end.lead !== "booking" || end.soft)) outcome.push({ t: "booked", tone: "ok" });
  }
  const all = [...groups.flat(), ...outcome];
  if (all.length <= max || groups.length < 3) return all;
  // long journeys: the first visit, "+N visits", then as many of the last visits as fit
  const head = groups[0]!;
  let tail: Chip[] = [];
  let kept = 0;
  for (let i = groups.length - 1; i > 0; i--) {
    const next = [...groups[i]!, ...tail];
    if (head.length + 1 + next.length + outcome.length > max && kept > 0) break;
    tail = next;
    kept++;
  }
  const hidden = groups.length - 1 - kept;
  return hidden > 0 ? [...head, { t: `+${hidden} visit${hidden === 1 ? "" : "s"}`, tone: "page" }, ...tail, ...outcome] : all;
}

/** Channels in order with repeats collapsed: Google Ads → Google Ads → Direct = Google Ads → Direct. */
export function collapse(channels: string[]): string[] {
  return channels.filter((c, i) => c !== channels[i - 1]);
}

/** "Instagram → Google Ads", or one channel when it both started and closed it. */
export function creditLine(channels: string[]): string {
  const seq = collapse(channels);
  if (!seq.length) return "—";
  if (seq.length === 1) return channelShort(seq[0]);
  return `${channelShort(seq[0])} → ${channelShort(seq[seq.length - 1])}`;
}

/** Shared credit for one customer: each channel on the path gets an equal share (same rule as Journey Map › Who gets credit). */
export function sharedCredit(channels: string[]): { channel: string; share: number; started: boolean; closed: boolean }[] {
  const seq = collapse(channels);
  if (!seq.length) return [];
  const per = new Map<string, number>();
  for (const c of seq) per.set(c, (per.get(c) ?? 0) + 1 / seq.length);
  return [...per.entries()].map(([channel, share]) => ({ channel, share, started: channel === seq[0], closed: channel === seq[seq.length - 1] }));
}

/** Gap between visits in words: "same day", "next day", "2 days later", "3 weeks later". */
export function gapLabel(fromIso: string, toIso: string, tz = "UTC"): string {
  const ms = Date.parse(toIso) - Date.parse(fromIso);
  if (!Number.isFinite(ms) || ms < 0) return "";
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: tz });
  const d = Math.round((Date.parse(day(toIso)) - Date.parse(day(fromIso))) / 86_400_000);
  if (d <= 0) {
    const h = Math.round(ms / 3_600_000);
    return h < 1 ? `${Math.max(1, Math.round(ms / 60_000))} min later` : `${h} hour${h === 1 ? "" : "s"} later`;
  }
  if (d === 1) return "next day";
  if (d < 14) return `${d} days later`;
  if (d < 60) return `${Math.round(d / 7)} weeks later`;
  return `${Math.round(d / 30)} months later`;
}

export const durationLabel = (ms: number | null | undefined) => {
  if (ms == null || !Number.isFinite(ms)) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} m ${String(s % 60).padStart(2, "0")} s`;
  return `${Math.floor(m / 60)} h ${m % 60} m`;
};

/** Page name for display. Health-sensitive sites show only the page type next to a person's name. */
export function pageName(step: Pick<PageStep, "path" | "type">, healthSensitive: boolean): string {
  const t = step.type ? pageTypeLabel(step.type) : null;
  if (healthSensitive) return t && t !== "—" ? `${t} page` : "A page";
  if (step.path === "/") return "Homepage";
  return t && t !== "—" ? `${t} · ${step.path}` : step.path;
}

const DEVICE: Record<string, string> = { phone: "phone", desktop: "computer", tablet: "tablet" };

/**
 * One plain sentence telling the journey. Every number comes from the data.
 * e.g. "They first came from a Meta ad and left after 47 s. 2 days later they came back from Google search
 * and quit the form at Phone. Next day Google Ads brought them back and they booked. They paid $120."
 */
export function storySentence(visits: Visit[], end: Ending, opts: { tz?: string; money?: (cents: number) => string; valueCents?: number | null; who?: string } = {}): string {
  const who = opts.who ?? "They";
  if (!visits.length) {
    if (end.kind === "lead" && end.offline) return `${who} came in offline (added by you), so there are no website visits to show.`;
    return `${who} reached you without a website visit we could see (a call, or the visitor declined cookies).`;
  }
  const parts: string[] = [];
  visits.forEach((v, i) => {
    const from = i === 0 ? "first came from" : "came back from";
    const lead = i === 0 ? who : `${gapLabel(visits[i - 1]!.endAt, v.at, opts.tz)}, ${who.toLowerCase() === "they" ? "they" : who}`.replace(/^./, (c) => c.toUpperCase());
    const src = `${article(channelShort(v.channel))}`;
    const last = i === visits.length - 1;
    let did: string;
    if (v.formQuit !== null && !(last && end.kind === "lead" && v.acted === "form")) did = v.formQuit ? `quit the form at ${v.formQuit}` : "started the form and didn't send it";
    else if (last && end.kind === "lead") did = end.lead === "booking" ? (end.soft ? "clicked to book (the booking itself isn't confirmed)" : "booked") : end.lead === "call" ? "called" : end.lead === "form" ? "sent the form" : "reached out";
    else if (v.acted) did = v.acted === "call" ? "tapped to call" : v.acted === "form" ? "sent a form" : v.acted === "booking" ? "booked" : `tapped to ${v.acted}`;
    else if (v.bookingClicked) did = "clicked to book but didn't finish";
    else did = `left after ${durationLabel(v.engagedMs)}`;
    const dev = i === 0 && v.device ? ` on a ${DEVICE[v.device] ?? v.device}` : "";
    parts.push(`${lead} ${from} ${src}${dev} and ${did}.`);
  });
  if (visits.length > 6) {
    const first = parts[0]!;
    const tail = parts.slice(-2);
    parts.splice(0, parts.length, first, `${visits.length - 3} more visits followed.`, ...tail);
  }
  if (end.kind === "lead") {
    if (end.status === "won") parts.push(opts.valueCents != null && opts.money ? `${who} paid ${opts.money(opts.valueCents)}.` : `${who} became a paying customer.`);
    else if (end.status === "showed") parts.push(`${who} showed up.`);
    else if (end.status === "lost") parts.push("It wasn't a fit.");
  }
  return parts.join(" ");
}
const article = (s: string) => (/^(Meta ad|AI assistant|Other website)$/.test(s) ? (/^[AEIOU]/.test(s) ? `an ${s}` : `a ${s}`) : s);

/** The visit to blame, and which Journey Map step it maps to (the step they didn't reach). */
export function leakOf(v: Visit, kind: "service" | "store" = "service"): string | null {
  if (v.acted) return null;
  const types = new Set(v.pages.map((p) => p.type));
  if (kind === "store") {
    if (types.has("checkout")) return "done";
    if (types.has("cart")) return "checkout";
    if (types.has("product")) return "added";
    return v.pageCount > 1 || v.engagedMs >= 10_000 ? "saw_product" : "stayed";
  }
  if (v.formQuit !== null || v.bookingClicked) return "done";
  if (types.has("pricing")) return "started";
  if (types.has("service") || types.has("landing") || types.has("location")) return "saw_pricing";
  return v.pageCount > 1 || v.engagedMs >= 10_000 ? "saw_service" : "stayed";
}
