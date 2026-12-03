/**
 * Small, pure helpers the report pages share: date ranges, channel labels, the click-to-client steps
 * and where the biggest drop is, period-over-period change, cost per X. No made-up numbers: anything
 * that can't be worked out returns null and the page shows "—".
 */
import type { Channel } from "./types.ts";

export const CHANNEL_LABELS: Record<Channel, string> = {
  google_ads: "Google Ads",
  google_organic: "Google search",
  google_maps: "Google Maps",
  meta_paid: "Facebook & Instagram ads",
  meta_organic: "Facebook & Instagram",
  bing_ads: "Microsoft Ads",
  bing_organic: "Bing search",
  tiktok: "TikTok",
  linkedin: "LinkedIn",
  ai_assistant: "AI assistants",
  email: "Email",
  referral: "Other websites",
  direct: "Direct or typed in",
  other: "Other",
};
export const channelLabel = (c: string) => CHANNEL_LABELS[c as Channel] ?? c;

/** Which manual-spend platform pays for which channel. */
export const SPEND_CHANNEL: Record<string, Channel> = { google_ads: "google_ads", meta: "meta_paid", bing_ads: "bing_ads", tiktok: "tiktok", linkedin: "linkedin" };
export const SPEND_PLATFORMS = [
  { key: "google_ads", label: "Google Ads" },
  { key: "meta", label: "Facebook & Instagram ads" },
  { key: "bing_ads", label: "Microsoft Ads" },
  { key: "other", label: "Other ads" },
] as const;

export const RANGES = [7, 30, 90] as const;
export type RangeDays = (typeof RANGES)[number];

export interface DateRange {
  days: RangeDays;
  from: Date;
  to: Date;
  prevFrom: Date;
  prevTo: Date;
  compare: boolean;
}

/** ?range=7|30|90 (default 30), ?compare=1. The range ends now. */
export function parseRange(sp: { range?: string | string[]; compare?: string | string[] }, now = new Date()): DateRange {
  const raw = Number(Array.isArray(sp.range) ? sp.range[0] : sp.range);
  const days = (RANGES as readonly number[]).includes(raw) ? (raw as RangeDays) : 30;
  const to = now;
  const from = new Date(to.getTime() - days * 86_400_000);
  const prevTo = from;
  const prevFrom = new Date(from.getTime() - days * 86_400_000);
  const c = Array.isArray(sp.compare) ? sp.compare[0] : sp.compare;
  return { days, from, to, prevFrom, prevTo, compare: c === "1" };
}

/** Share change, e.g. 0.25 = +25%. null when there's no base to compare with. */
export function change(now: number | null | undefined, before: number | null | undefined): number | null {
  if (now == null || before == null || before === 0) return null;
  return (now - before) / before;
}

/** cost per thing in cents, or null when either side is missing/zero. */
export function costPer(spendCents: number | null | undefined, count: number | null | undefined): number | null {
  if (!spendCents || !count) return null;
  return Math.round(spendCents / count);
}

export interface Step {
  key: string;
  label: string;
  n: number | null;
  /** share of the previous step that made it here */
  rate: number | null;
}

export interface FunnelInput {
  visits: number;
  engaged: number;
  reached_out: number;
  leads: number;
  booked: number;
  won: number;
  /** have any outcomes been recorded at all? if not, booked/won are unknown, not zero */
  outcomesKnown: boolean;
}

/** From click to client. Booked/won show "—" until outcomes are recorded. */
export function funnel(f: FunnelInput): { steps: Step[]; biggestDrop: Step | null } {
  const raw: [string, string, number | null][] = [
    ["visits", "Visits", f.visits],
    ["engaged", "Looked around", f.engaged],
    ["reached_out", "Tapped call or started a form", f.reached_out],
    ["leads", "Became leads", f.leads],
    ["booked", "Booked", f.outcomesKnown ? f.booked : null],
    ["won", "Became clients", f.outcomesKnown ? f.won : null],
  ];
  const steps: Step[] = raw.map(([key, label, n], i) => {
    const prev = i > 0 ? raw[i - 1]![2] : null;
    return { key, label, n, rate: n != null && prev ? Math.min(1, n / prev) : null };
  });
  // The biggest drop is the lowest pass-through rate where the step before had enough people to judge (5+).
  const candidates = steps.filter((s, i) => i > 0 && s.rate != null && (steps[i - 1]!.n ?? 0) >= 5);
  const biggestDrop = candidates.length ? candidates.reduce((a, b) => (b.rate! < a.rate! ? b : a)) : null;
  return { steps, biggestDrop };
}

/** "Mon–Fri mornings" style answer for when leads come in: the busiest hour block and day. */
export function busiestTimes(byHour: number[], byDow: number[]): { hour: number | null; day: number | null } {
  const max = (a: number[]) => {
    const m = Math.max(0, ...a);
    return m > 0 ? a.indexOf(m) : null;
  };
  const day = max(byDow);
  return { hour: max(byHour), day: day == null ? null : day + 1 };
}

export const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const hourLabel = (h: number) => (h === 0 ? "12 am" : h < 12 ? `${h} am` : h === 12 ? "12 pm" : `${h - 12} pm`);
