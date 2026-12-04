/**
 * The global filter bar's state, shared by every data page, the server query builder and the API.
 * State lives in the URL: ?range=&from=&to=&cmp=1&q=ads&site=&plat=&camp=&kw=&dev=&lp=&area=&vis=
 * One parser, one serialiser, one shape sent to the database (`p_f`), so no page has its own filter logic.
 */
import type { DateRange } from "./report.ts";

export const QUICK = [
  { key: "all", label: "All traffic" },
  { key: "ads", label: "Ads" },
  { key: "organic", label: "Organic" },
  { key: "maps", label: "Maps" },
  { key: "ai", label: "AI" },
] as const;
export type Quick = (typeof QUICK)[number]["key"];

/** Channels behind each quick switch. The SQL builder uses the same lists (sigmere.f_match). */
export const QUICK_CHANNELS: Record<Exclude<Quick, "all">, string[]> = {
  ads: ["google_ads", "meta_paid", "bing_ads", "tiktok", "linkedin"],
  organic: ["google_organic", "bing_organic", "meta_organic"],
  maps: ["google_maps"],
  ai: ["ai_assistant"],
};

export const DIMS = [
  { key: "site", label: "Website" },
  { key: "plat", label: "Platform" },
  { key: "camp", label: "Campaign" },
  { key: "kw", label: "Ad or keyword" },
  { key: "dev", label: "Device" },
  { key: "lp", label: "Landing page" },
  { key: "area", label: "Area" },
  { key: "vis", label: "Visitor" },
] as const;
export type Dim = (typeof DIMS)[number]["key"];
export const DIM_KEYS = DIMS.map((d) => d.key) as Dim[];
export const dimLabel = (d: Dim) => DIMS.find((x) => x.key === d)?.label ?? d;

export const PRESETS = [
  { key: "7", label: "Last 7 days" },
  { key: "30", label: "Last 30 days" },
  { key: "90", label: "Last 90 days" },
  { key: "year", label: "This year" },
  { key: "custom", label: "Custom…" },
] as const;
export type Preset = (typeof PRESETS)[number]["key"];

export interface Filters {
  range: Preset;
  from: string | null; // YYYY-MM-DD, custom only
  to: string | null; // YYYY-MM-DD inclusive, custom only
  cmp: boolean;
  q: Quick;
  dims: Partial<Record<Dim, string>>;
}

export const DEFAULT_FILTERS: Filters = { range: "30", from: null, to: null, cmp: false, q: "all", dims: {} };

/** Every URL key the filter bar owns. Links between views carry exactly these. */
export const FILTER_PARAMS = ["range", "from", "to", "cmp", "q", ...DIM_KEYS] as const;

type SP = Record<string, string | string[] | undefined> | URLSearchParams;
const get = (sp: SP, k: string): string | undefined => {
  if (sp instanceof URLSearchParams) return sp.get(k) ?? undefined;
  const v = sp[k];
  return Array.isArray(v) ? v[0] : v;
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 400;

export function parseFilters(sp: SP): Filters {
  const rawRange = get(sp, "range");
  const from = get(sp, "from");
  const to = get(sp, "to");
  let range: Preset = (PRESETS.some((p) => p.key === rawRange) ? rawRange : "30") as Preset;
  const customOk = !!from && DAY.test(from) && !!to && DAY.test(to) && from <= to;
  if (customOk && (range === "custom" || !rawRange)) range = "custom";
  if (range === "custom" && !customOk) range = "30";
  const q = (QUICK.some((x) => x.key === get(sp, "q")) ? get(sp, "q") : "all") as Quick;
  const dims: Partial<Record<Dim, string>> = {};
  for (const d of DIM_KEYS) {
    const v = get(sp, d)?.trim();
    if (v) dims[d] = v.slice(0, 200);
  }
  if (dims.vis && dims.vis !== "new" && dims.vis !== "returning") delete dims.vis;
  // `compare=1` is the pre-v2 name for cmp; old links keep working.
  const cmp = get(sp, "cmp") === "1" || get(sp, "compare") === "1";
  return { range, from: range === "custom" ? from! : null, to: range === "custom" ? to! : null, cmp, q, dims };
}

/** The URL query for a filter state. Defaults are left out so URLs stay short. */
export function filtersToQuery(f: Filters): URLSearchParams {
  const q = new URLSearchParams();
  if (f.range === "custom" && f.from && f.to) {
    q.set("range", "custom");
    q.set("from", f.from);
    q.set("to", f.to);
  } else if (f.range !== "30") q.set("range", f.range);
  if (f.cmp) q.set("cmp", "1");
  if (f.q !== "all") q.set("q", f.q);
  for (const d of DIM_KEYS) if (f.dims[d]) q.set(d, f.dims[d]!);
  return q;
}

/** Carry the current filters onto a link (keeps the link's own params, e.g. ?tab=). */
export function withFilters(href: string, sp: SP): string {
  const [path = "", own] = href.split("?");
  const q = filtersToQuery(parseFilters(sp));
  if (own) for (const [k, v] of new URLSearchParams(own)) q.set(k, v);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

/** Only the filter params from a query (used for saved views and the API). */
export function filterQueryString(sp: SP): string {
  return filtersToQuery(parseFilters(sp)).toString();
}

/** The date window. "This year" and custom are in UTC days; presets end now. Capped at 400 days. */
export function filterRange(f: Filters, now = new Date()): DateRange {
  let from: Date;
  let to: Date;
  if (f.range === "custom" && f.from && f.to) {
    from = new Date(`${f.from}T00:00:00Z`);
    to = new Date(new Date(`${f.to}T00:00:00Z`).getTime() + 86_400_000);
    if (to.getTime() - from.getTime() > MAX_DAYS * 86_400_000) from = new Date(to.getTime() - MAX_DAYS * 86_400_000);
  } else if (f.range === "year") {
    to = now;
    from = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  } else {
    to = now;
    from = new Date(to.getTime() - Number(f.range) * 86_400_000);
  }
  const span = to.getTime() - from.getTime();
  const days = Math.max(1, Math.round(span / 86_400_000));
  return { days, from, to, prevFrom: new Date(from.getTime() - span), prevTo: from, compare: f.cmp };
}

/** What the database builder gets (sigmere.f_match). Empty object = no filter. */
export function rpcFilters(f: Filters): Record<string, string> {
  const out: Record<string, string> = {};
  if (f.q !== "all") out.q = f.q;
  for (const d of DIM_KEYS) if (f.dims[d]) out[d] = f.dims[d]!;
  return out;
}

export const hasSegment = (f: Filters) => f.q !== "all" || Object.keys(f.dims).length > 0;

export function rangeLabel(f: Filters): string {
  if (f.range === "custom" && f.from && f.to) return `${f.from} to ${f.to}`;
  return PRESETS.find((p) => p.key === f.range)?.label ?? "Last 30 days";
}

/** Human label for a filter value ("Phone", "New visitors", platform names). Campaign names come from the server. */
export function valueLabel(d: Dim, v: string): string {
  if (d === "vis") return v === "new" ? "New" : "Returning";
  if (d === "dev") return ({ phone: "Phone", desktop: "Desktop", tablet: "Tablet" } as Record<string, string>)[v] ?? v;
  if (d === "plat") return PLATFORM_LABELS[v] ?? v;
  return v;
}

export const PLATFORM_LABELS: Record<string, string> = {
  google: "Google", meta: "Facebook & Instagram", bing: "Microsoft Bing", tiktok: "TikTok", linkedin: "LinkedIn",
  chatgpt: "ChatGPT", perplexity: "Perplexity", gemini: "Gemini", claude: "Claude", copilot: "Copilot",
  direct: "Direct", email: "Email", referral: "Other websites", other: "Other",
};

/**
 * Which filters a widget can honour. Spend comes from the ad platform, so it has no landing page,
 * device, visitor or website; a widget given one of those greys out with a short note.
 */
export type WidgetKind = "visits" | "spend";
export function unsupported(f: Filters, kind: WidgetKind): Dim[] {
  if (kind === "visits") return [];
  return (["site", "dev", "lp", "vis", "kw", "area"] as Dim[]).filter((d) => !!f.dims[d]);
}
export function unsupportedNote(dims: Dim[]): string | null {
  if (!dims.length) return null;
  return `Ad spend can't be split by ${dims.map((d) => dimLabel(d).toLowerCase()).join(" or ")}, so this shows all of it.`;
}
