/**
 * Journey Map › Drop-off (master plan §3.6, v2 refinement §4). Pure functions: the database groups
 * visitors by how far they got (`report_dropoff`), and this turns that into stages, drops, reasons and money.
 *
 * - A stage counts everyone who got at least that far, so each stage = previous − lost.
 * - Stages that need a page type nobody visited ("Saw pricing" on a site with no pricing page) are left out
 *   and listed as skipped, never shown as a 100% drop.
 * - Reasons: tag-only rules until Google Ads is connected; only with 30+ visitors at the step; shares can overlap;
 *   the rest is "No clear reason yet". Visitors who came back within 7 days are "Not lost, just slower".
 * - Money: leak value = (healthy − actual) × entering × later-step rates × value of a customer. No healthy rate
 *   or no customer value → no dollars, the count only. Never invented.
 */

export type BusinessKind = "service" | "store";

export const STAGES: Record<BusinessKind, { key: string; label: string; short: string; needs?: string }[]> = {
  // `short` = where people are when they leave after this stage ("Why 79 people left at the booking form or call step")
  service: [
    { key: "landed", label: "Landed", short: "on the first page" },
    { key: "stayed", label: "Stayed 10 s+", short: "before seeing a service" },
    { key: "saw_service", label: "Saw a service", short: "on a service page", needs: "service" },
    { key: "saw_pricing", label: "Saw pricing", short: "on the pricing page", needs: "pricing" },
    { key: "started", label: "Started booking, form or call", short: "at the booking form or call step" },
    { key: "done", label: "Booked", short: "after booking" },
  ],
  store: [
    { key: "landed", label: "Landed", short: "on the first page" },
    { key: "stayed", label: "Stayed 10 s+", short: "before seeing a product" },
    { key: "saw_product", label: "Saw a product", short: "on a product page", needs: "product" },
    { key: "added", label: "Added to cart", short: "at the cart", needs: "cart" },
    { key: "checkout", label: "Started checkout", short: "at checkout", needs: "checkout" },
    { key: "done", label: "Paid", short: "after paying" },
  ],
};

export const kindOfIndustry = (industry: string | null | undefined): BusinessKind => (industry === "ecommerce" ? "store" : "service");

/** One row from sigmere.report_dropoff: visitors with the same stage flags (bit i = reached stage i) and device. */
export interface DropGroup {
  mask: number;
  dev: string | null;
  n: number;
  slow_phone: number;
  bot: number;
  low_scroll: number;
  broken: number;
  price_hunt: number;
  field_quit: number;
  booking_issue: number;
  outside: number;
  came_back: number;
}

export interface DropoffRaw {
  /** page types seen in the window (any visitor), so stages that need them can be shown */
  seen_types: string[];
  groups: DropGroup[];
  /** keyed by the stage index (in STAGES) people got to last: most-hit broken element and most-quit field */
  top_el: Record<string, string | null>;
  top_field: Record<string, string | null>;
  lcp_p75_phone: number | null;
  /** up to 3 recent visitors per last stage (index in STAGES) */
  examples: { last: number; visitor_id: string; at: string; path: string[]; lead_id: string | null }[];
}

export const REASONS = {
  slow_phone: { what: "Page too slow on phones", signal: "real-user page speed (LCP) on phones", action: "See speed fixes", fix: "Make the landing page load faster on phones: smaller images, fewer scripts above the fold." },
  outside: { what: "Outside your service area", signal: "approximate visitor location vs your service area", action: "Exclude these areas", fix: "Exclude the areas you don't serve from your ads (a recommendation you approve)." },
  bot: { what: "Bots or accidental clicks", signal: "under 2 seconds, one page, no scrolling", action: "See these visits", fix: "Exclude placements and audiences that send instant bounces." },
  low_scroll: { what: "No clear next step on phones", signal: "phone visitors who never scrolled past the first screen", action: "Add a sticky call bar", fix: "Add a sticky call and book bar on phones so the next step is always on screen." },
  broken: { what: "Tapping things that don't work", signal: "rage and dead clicks", action: "Show the element", fix: "Make the element people keep tapping work, or stop it looking clickable." },
  price_hunt: { what: "Looking for prices", signal: "scrolled to the bottom of a service page, never saw prices", action: "Show “from $” prices", fix: "Show a “from $” price near the top of each service page." },
  field_quit: { what: "Form field quits", signal: "the last field touched before leaving the form", action: "Shorten the form", fix: "Make the field people quit on optional, or remove it." },
  booking_issue: { what: "Booking tool problems", signal: "booking clicks with no booking confirmed", action: "Check the booking tool", fix: "Check the booking tool shows open times and keeps the visit when it opens." },
  came_back: { what: "Not lost, just slower", signal: "came back within 7 days", action: "See them", fix: "" },
} as const;
export type ReasonKey = keyof typeof REASONS;

/** Which reasons can explain leaving after each stage (by stage key). */
const REASONS_AT: Record<string, ReasonKey[]> = {
  landed: ["slow_phone", "bot", "outside", "broken"],
  stayed: ["low_scroll", "slow_phone", "outside", "broken"],
  saw_service: ["price_hunt", "low_scroll", "outside", "broken"],
  saw_pricing: ["low_scroll", "outside", "broken"],
  started: ["field_quit", "booking_issue", "broken"],
  saw_product: ["price_hunt", "broken", "low_scroll"],
  added: ["broken"],
  checkout: ["broken"],
};

export const MIN_AT_STEP = 30;

export interface Healthy {
  /** continuation rate into the next stage, 0–1 */
  rate: number;
  source_kind: "own" | "network" | "paidmedia" | "public";
  label: string;
  as_of: string | null;
  n: number | null;
}

export interface CustomerValue {
  cents: number;
  label: string;
  estimated: boolean;
}

export interface Reason {
  key: ReasonKey;
  what: string;
  n: number;
  share: number;
  evidence: string;
  signal: string;
  action: string;
}

export interface Drop {
  /** index into stages of the stage people left after */
  from: number;
  to: number;
  fromKey: string;
  toKey: string;
  where: string;
  entering: number;
  lost: number;
  cameBack: number;
  rate: number | null;
  phone: { entering: number; rate: number | null };
  desktop: { entering: number; rate: number | null };
  reasons: Reason[];
  unexplained: number;
  enough: boolean;
  monthlyCents: number | null;
  healthy: Healthy | null;
  examples: DropoffRaw["examples"];
  fix: string | null;
  costliest: boolean;
  math: { entering: number; actual: number; healthy: number; later: number; valueCents: number; months: number } | null;
}

export interface Dropoff {
  kind: BusinessKind;
  stages: { key: string; label: string; n: number }[];
  skipped: { key: string; label: string; why: string }[];
  drops: Drop[];
  total: number;
  done: number;
  monthlyCents: number | null;
  costliest: number | null;
}

const bit = (mask: number, i: number) => (mask & (1 << i)) !== 0;

/** Highest available stage the group reached. Stage 0 (landed) is everyone. */
function lastStage(mask: number, avail: number[]): number {
  let last = 0;
  for (let j = 1; j < avail.length; j++) if (bit(mask, avail[j]!)) last = j;
  return last;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function evidenceFor(key: ReasonKey, n: number, lost: number, ctx: { lcp: number | null; el: string | null; field: string | null }): string {
  const of = `${n} of the ${lost}`;
  switch (key) {
    case "slow_phone":
      return `${of} were on phones where the page took over 3 seconds to show${ctx.lcp ? ` (typical: ${(ctx.lcp / 1000).toFixed(1)} s)` : ""}.`;
    case "outside":
      return `${of} were browsing from a town outside your service area (approximate location).`;
    case "bot":
      return `${of} left in under 2 seconds without scrolling.`;
    case "low_scroll":
      return `${of} were on phones and never scrolled past the first screen.`;
    case "broken":
      return `${of} tapped something that didn't respond${ctx.el ? `, most often “${ctx.el}”` : ""}.`;
    case "price_hunt":
      return `${of} scrolled to the bottom of a service page and never saw a price.`;
    case "field_quit":
      return `${of} started the form and quit${ctx.field ? `, most often at “${ctx.field}”` : ""}.`;
    case "booking_issue":
      return `${of} clicked to book but no booking came through.`;
    case "came_back":
      return `${of} came back within 7 days, so they aren't counted as lost money.`;
  }
}

export function buildDropoff(
  raw: DropoffRaw,
  opts: { kind: BusinessKind; days: number; healthy: Record<string, Healthy | null>; value: CustomerValue | null },
): Dropoff {
  const defs = STAGES[opts.kind];
  const seen = new Set(raw.seen_types);
  const availIdx: number[] = [];
  const skipped: Dropoff["skipped"] = [];
  defs.forEach((d, i) => {
    if (!d.needs || seen.has(d.needs)) availIdx.push(i);
    else skipped.push({ key: d.key, label: d.label, why: `No ${d.needs} pages found yet. Set page types in Site health › Website.` });
  });
  const stages = availIdx.map((i) => ({ key: defs[i]!.key, label: defs[i]!.label, n: 0 }));
  const groups = raw.groups.map((g) => ({ ...g, last: lastStage(g.mask, availIdx) }));
  for (const g of groups) for (let j = 0; j <= g.last; j++) stages[j]!.n += g.n;
  const total = stages[0]?.n ?? 0;
  const done = stages[stages.length - 1]?.n ?? 0;
  const months = opts.days / 30;

  const drops: Drop[] = [];
  for (let j = 0; j < stages.length - 1; j++) {
    const from = stages[j]!;
    const to = stages[j + 1]!;
    const left = groups.filter((g) => g.last === j);
    const lost = from.n - to.n;
    const sum = (k: keyof DropGroup, rows = left) => rows.reduce((s, g) => s + (g[k] as number), 0);
    const devRate = (isPhone: boolean) => {
      const reached = groups.filter((g) => g.last >= j && (g.dev === "phone") === isPhone);
      const entering = reached.reduce((s, g) => s + g.n, 0);
      const cont = reached.filter((g) => g.last >= j + 1).reduce((s, g) => s + g.n, 0);
      return { entering, rate: entering ? cont / entering : null };
    };
    const enough = from.n >= MIN_AT_STEP;
    const defIdx = availIdx[j]!;
    const ctx = { lcp: raw.lcp_p75_phone, el: raw.top_el[String(defIdx)] ?? null, field: raw.top_field[String(defIdx)] ?? null };
    const cameBack = sum("came_back");
    const reasons: Reason[] = [];
    if (enough && lost > 0) {
      for (const k of REASONS_AT[from.key] ?? []) {
        const n = sum(k as keyof DropGroup);
        if (n > 0) reasons.push({ key: k, what: REASONS[k].what, n, share: n / lost, evidence: evidenceFor(k, n, lost, ctx), signal: REASONS[k].signal, action: REASONS[k].action });
      }
      reasons.sort((a, b) => b.n - a.n);
      if (cameBack > 0) reasons.push({ key: "came_back", what: REASONS.came_back.what, n: cameBack, share: cameBack / lost, evidence: evidenceFor("came_back", cameBack, lost, ctx), signal: REASONS.came_back.signal, action: REASONS.came_back.action });
    }
    const explained = Math.min(lost, reasons.reduce((m, r) => Math.max(m, r.n), 0));
    const rate = from.n ? to.n / from.n : null;
    const healthy = opts.healthy[to.key] ?? null;
    let monthlyCents: number | null = null;
    let math: Drop["math"] = null;
    if (healthy && opts.value && rate !== null && to.n > 0 && healthy.rate > rate) {
      const later = done / to.n;
      // never count more than the people who really left and didn't come back
      const excess = Math.min((healthy.rate - rate) * from.n, Math.max(0, lost - cameBack));
      monthlyCents = Math.round((excess * later * opts.value.cents) / Math.max(months, 1 / 30));
      math = { entering: from.n, actual: rate, healthy: healthy.rate, later, valueCents: opts.value.cents, months };
    } else if (healthy && opts.value && rate !== null && healthy.rate <= rate) {
      monthlyCents = 0;
    }
    const top = reasons.find((r) => r.key !== "came_back");
    drops.push({
      from: j, to: j + 1, fromKey: from.key, toKey: to.key, where: defs[defIdx]!.short,
      entering: from.n, lost, cameBack, rate,
      phone: devRate(true), desktop: devRate(false),
      reasons, unexplained: enough ? Math.max(0, lost - explained) : lost, enough,
      monthlyCents, healthy,
      examples: raw.examples.filter((e) => e.last === defIdx).slice(0, 3),
      fix: top ? REASONS[top.key].fix || null : null,
      costliest: false, math,
    });
  }
  // Costliest by dollars when we have them, otherwise by people (and the label says so).
  const withMoney = drops.filter((d) => (d.monthlyCents ?? 0) > 0);
  let costliest: number | null = null;
  if (withMoney.length) costliest = drops.indexOf(withMoney.reduce((a, b) => ((b.monthlyCents ?? 0) > (a.monthlyCents ?? 0) ? b : a)));
  else if (drops.some((d) => d.lost > 0)) costliest = drops.indexOf(drops.reduce((a, b) => (b.lost > a.lost ? b : a)));
  if (costliest !== null) drops[costliest]!.costliest = true;
  const anyMoney = drops.some((d) => d.monthlyCents !== null);
  const monthlyCents = anyMoney ? drops.reduce((s, d) => s + (d.monthlyCents ?? 0), 0) : null;
  return { kind: opts.kind, stages, skipped, drops, total, done, monthlyCents, costliest };
}

export const money = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-CA")}`;

/** The plain-words summary. Numbers are filled in, never written by a model. */
export function summarySentence(d: Dropoff, who: string): string {
  if (!d.total) return "";
  const doneLabel = d.kind === "store" ? "paid" : "booked";
  const head = `Of ${d.total.toLocaleString("en-CA")} ${d.total === 1 ? "person" : "people"} who ${who}, ${d.done.toLocaleString("en-CA")} ${doneLabel} (${(d.total ? (d.done / d.total) * 100 : 0).toFixed(1)}%).`;
  if (d.costliest === null) return head;
  const c = d.drops[d.costliest]!;
  if (c.monthlyCents && c.monthlyCents > 0) return `${head} You lose the most money ${c.where}: ${c.lost.toLocaleString("en-CA")} people, about ${money(c.monthlyCents)} a month.`;
  return `${head} You lose the most people ${c.where}: ${c.lost.toLocaleString("en-CA")}.`;
}

/** Healthy rate: the business's own history first, then network (5+ businesses), PaidMedia.ca, public. Reference-only reports never set dollars. */
export function pickHealthy(rows: (Healthy & { reference?: boolean })[]): Healthy | null {
  const order: Healthy["source_kind"][] = ["own", "network", "paidmedia", "public"];
  const ok = rows.filter((r) => !r.reference && r.rate > 0 && r.rate <= 1 && (r.source_kind !== "network" || (r.n ?? 0) >= 5));
  ok.sort((a, b) => order.indexOf(a.source_kind) - order.indexOf(b.source_kind));
  return ok[0] ?? null;
}

/**
 * Own history as a healthy rate: the median monthly continuation rate over earlier months,
 * only from months with 30+ people at the step, and at least 3 such months.
 */
export function ownHealthy(months: { entering: number; continued: number; month: string }[]): Healthy | null {
  const ok = months.filter((m) => m.entering >= MIN_AT_STEP).map((m) => m.continued / m.entering).sort((a, b) => a - b);
  if (ok.length < 3) return null;
  const mid = ok.length / 2;
  const median = ok.length % 2 ? ok[Math.floor(mid)]! : (ok[mid - 1]! + ok[mid]!) / 2;
  return { rate: median, source_kind: "own", label: `Your own last ${ok.length} months (median)`, as_of: months[months.length - 1]?.month ?? null, n: ok.length };
}

/** Counts per stage from raw groups (used for the 6-month trend: one call per month). */
export function stageCounts(raw: DropoffRaw, kind: BusinessKind): Record<string, number> {
  const d = buildDropoff(raw, { kind, days: 30, healthy: {}, value: null });
  return Object.fromEntries(d.stages.map((s) => [s.key, s.n]));
}

export const pctLabel = (r: number | null) => (r === null ? "—" : pct(r));
