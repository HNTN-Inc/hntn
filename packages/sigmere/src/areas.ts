/**
 * Sources › Area map (FSA report): spend vs customers by postal area, and what to do about each area.
 * Formulas from 05-area-and-leak-formulas.md, with the v2 changes (Untapped, "not enough visits", waste banner).
 *
 *   gap (pts) = area's share of spend − area's share of customers
 *   Cut       spend > $150 (scaled to the date range) and 0 customers
 *   Reduce    gap > +3 pts
 *   Boost     gap < −3 pts and at least 1 customer
 *   Untapped  no spend, and 30+ visits or Keyword Planner demand
 *   Hold      otherwise (within ±1.5 pts is neutral)
 * Areas under 30 visits can't be Reduce/Boost: they say "Not enough visits yet". Cut needs no visits: the spend is real.
 * Nothing here changes ads: every action becomes a recommendation for approval.
 */
export const MIN_AREA_VISITS = 30;
export const CUT_SPEND_CENTS_30D = 15_000;
/**
 * Cut / Reduce / Boost need customers Sigmere can place on the map. With fewer than this many located
 * customers in the period (e.g. the tag can't see leads yet), every area is Hold: "no customers" would
 * only mean "not measured", and cutting a good area on that basis would lose real business.
 */
export const MIN_LOCATED_CUSTOMERS = 5;

export type AreaAction = "cut" | "reduce" | "hold" | "boost" | "untapped";

export const AREA_ACTIONS: Record<AreaAction, { label: string; words: string }> = {
  boost: { label: "Boost", words: "brings more customers than its share of spend" },
  hold: { label: "Hold", words: "spend and customers roughly match" },
  reduce: { label: "Reduce", words: "gets more spend than its share of customers" },
  cut: { label: "Cut", words: "spend with no customers" },
  untapped: { label: "Untapped", words: "people come or search, but no ads run here" },
};

export interface AreaIn {
  code: string;
  cents: number;
  est: boolean;
  impr: number;
  clicks: number;
  visits: number;
  leads: number;
  booked: number;
  won: number;
  /** monthly searches from Keyword Planner, when connected */
  demand?: number | null;
}

export interface Area extends AreaIn {
  customers: number;
  spendShare: number;
  custShare: number;
  /** percentage points */
  gap: number;
  action: AreaAction;
  thin: boolean;
  costEach: number | null;
  /** cents a month at stake, for sorting */
  atStake: number;
}

export interface AreaReport {
  areas: Area[];
  totalCents: number;
  totalCustomers: number;
  /** "customers" = booked when outcomes are marked, otherwise real leads (and the page says so) */
  unit: "customers" | "leads";
  waste: { cents: number; share: number; n: number } | null;
  /** false when there aren't enough located customers to judge any area (then nothing is Cut/Reduce/Boost) */
  ready: boolean;
}

export function areaReport(rows: AreaIn[], opts: { days: number; outcomesKnown: boolean }): AreaReport {
  const unit = opts.outcomesKnown ? "customers" : "leads";
  const cust = (r: AreaIn) => (opts.outcomesKnown ? r.booked : r.leads);
  const totalCents = rows.reduce((s, r) => s + r.cents, 0);
  const totalCustomers = rows.reduce((s, r) => s + cust(r), 0);
  const ready = totalCustomers >= MIN_LOCATED_CUSTOMERS;
  const cutAt = Math.round((CUT_SPEND_CENTS_30D * opts.days) / 30);
  const months = Math.max(opts.days / 30, 1 / 30);
  const areas = rows.map((r): Area => {
    const customers = cust(r);
    const spendShare = totalCents ? r.cents / totalCents : 0;
    const custShare = totalCustomers ? customers / totalCustomers : 0;
    const gap = (spendShare - custShare) * 100;
    const thin = r.visits < MIN_AREA_VISITS;
    let action: AreaAction = "hold";
    if (r.cents === 0 && (r.visits >= MIN_AREA_VISITS || (r.demand ?? 0) > 0)) action = "untapped";
    else if (!ready) action = "hold";
    else if (r.cents > cutAt && customers === 0) action = "cut";
    else if (!thin && gap > 3) action = "reduce";
    else if (!thin && gap < -3 && customers >= 1) action = "boost";
    const atStake =
      action === "cut" ? r.cents / months
      : action === "reduce" || action === "boost" ? (Math.abs(gap) / 100) * (totalCents / months)
      : 0;
    return { ...r, customers, spendShare, custShare, gap, action, thin, costEach: customers ? Math.round(r.cents / customers) : null, atStake: Math.round(atStake) };
  });
  areas.sort((a, b) => b.atStake - a.atStake || b.cents - a.cents || b.visits - a.visits || a.code.localeCompare(b.code));
  const cut = areas.filter((a) => a.action === "cut");
  const wasteCents = cut.reduce((s, a) => s + a.cents, 0);
  return {
    areas, totalCents, totalCustomers, unit, ready,
    waste: cut.length ? { cents: wasteCents, share: totalCents ? wasteCents / totalCents : 0, n: cut.length } : null,
  };
}

/** One draft per area: what we'd change in the ad account, for approval. Never applied here. */
export function areaChange(a: Area): string | null {
  if (a.action === "cut") return `Exclude ${a.code} from your ad targeting (or set a −90% bid adjustment)`;
  if (a.action === "reduce") return `Lower the bid adjustment for ${a.code} by about ${Math.min(50, Math.round(a.gap * 5))}%`;
  if (a.action === "boost") return `Raise the bid adjustment for ${a.code} by about ${Math.min(30, Math.round(-a.gap * 3))}%`;
  if (a.action === "untapped") return `Add ${a.code} to your ad targeting`;
  return null;
}
