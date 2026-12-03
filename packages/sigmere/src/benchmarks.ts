/**
 * Benchmarks v1 and the value of a new client.
 * - Benchmarks are ranges (p25–p75) with a source and a date. The most local one wins
 *   (FSA → city → region → country). Missing = null, and the UI shows "—" with what unlocks it.
 * - Value has three labelled states: real (CRM/owner "Won $"), the owner's average ("est. · your value"),
 *   or a local estimate ("est. · typical {industry}, {city}"). They are never mixed.
 */
export type GeoLevel = "fsa" | "city" | "region" | "country";

export interface BenchmarkRow {
  industry: string;
  geo_level: GeoLevel;
  geo_code: string;
  metric: string;
  p25: number | null;
  p50: number | null;
  p75: number | null;
  n: number;
  source: string;
  as_of: string;
}

export const BENCHMARK_SOURCES: Record<string, string> = {
  paidmedia: "PaidMedia.ca",
  keyword_planner: "Google Keyword Planner",
  google_places: "Google Maps",
  statcan: "Statistics Canada",
  google_trends: "Google Trends",
  sigmere_network: "Sigmere network",
};

/** What each metric means and how to show it. `unlock` says what fills it when it's missing. */
export const METRICS: Record<string, { label: string; unit: "cents" | "count" | "pct" | "rating" | "months"; unlock: string }> = {
  cpc: { label: "Cost per click", unit: "cents", unlock: "PaidMedia.ca cost data, or connect Google Ads" },
  cpl: { label: "Cost per lead", unit: "cents", unlock: "PaidMedia.ca cost data" },
  monthly_searches: { label: "Searches a month nearby", unit: "count", unlock: "Google Keyword Planner data for your area" },
  competitors: { label: "Competitors nearby", unit: "count", unlock: "Google Places" },
  competitor_rating: { label: "Their average rating", unit: "rating", unlock: "Google Places" },
  households: { label: "Households in your area", unit: "count", unlock: "Statistics Canada import" },
  median_income: { label: "Median household income", unit: "cents", unlock: "Statistics Canada import" },
  /** p50 is a 12-bit mask of the top months (bit 0 = January) */
  busiest_months: { label: "Busiest months", unit: "months", unlock: "Google Keyword Planner data for your area" },
  visit_to_lead: { label: "Visits that become leads", unit: "pct", unlock: "5+ similar businesses on Sigmere" },
  lead_to_booked: { label: "Leads that book", unit: "pct", unlock: "5+ similar businesses reporting outcomes" },
};

const LEVEL_ORDER: GeoLevel[] = ["fsa", "city", "region", "country"];

export interface Place {
  industry: string | null;
  fsa?: string | null;
  city?: string | null;
  region?: string | null;
  country?: string | null;
}

export const geoCode = (level: GeoLevel, p: Place): string | null => {
  const norm = (s?: string | null) => (s ? s.trim().toLowerCase().replace(/\s+/g, "-") : null);
  if (level === "fsa") return p.fsa ? p.fsa.toUpperCase() : null;
  if (level === "city") return p.city && p.region ? `${norm(p.region)}:${norm(p.city)}` : null;
  if (level === "region") return p.region ? p.region.toUpperCase() : null;
  return p.country ? p.country.toUpperCase() : null;
};

/** The most local benchmark for a metric, own industry first, then "all" (e.g. households). */
export function pickBenchmark(rows: BenchmarkRow[], metric: string, place: Place): BenchmarkRow | null {
  const industries = [place.industry, "all"].filter(Boolean) as string[];
  for (const ind of industries) {
    for (const level of LEVEL_ORDER) {
      const code = geoCode(level, place);
      if (!code) continue;
      const hits = rows.filter((r) => r.metric === metric && r.industry === ind && r.geo_level === level && r.geo_code === code);
      // A network rate needs 5+ businesses; the database enforces it too.
      const ok = hits.filter((r) => r.source !== "sigmere_network" || r.n >= 5).sort((a, b) => b.as_of.localeCompare(a.as_of));
      if (ok[0]) return ok[0];
    }
  }
  return null;
}

const money = (cents: number, currency: string) =>
  new Intl.NumberFormat("en-CA", { style: "currency", currency, maximumFractionDigits: cents >= 10_000 ? 0 : 2, minimumFractionDigits: cents >= 10_000 || cents % 100 === 0 ? 0 : 2 }).format(cents / 100);
const count = (n: number) => new Intl.NumberFormat("en-CA", { maximumFractionDigits: 0 }).format(n);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 12-bit mask → "Mar, May, Jun" */
export const monthsFromMask = (mask: number): string => MONTHS.filter((_, i) => (mask >> i) & 1).join(", ");

/** Sources whose numbers are planning estimates, not measurements: always shown with "~" and "est.". */
export const ESTIMATE_SOURCES = new Set(["paidmedia"]);

/** "$3.10–$6.80" / "2,900" / "35–45%" / "4.7★" / "Mar, May, Jun"; estimates get "~". */
export function formatBenchmark(row: BenchmarkRow, currency = "CAD"): string {
  const s = formatValue(row, currency);
  return s !== "—" && ESTIMATE_SOURCES.has(row.source) ? `~${s}` : s;
}

function formatValue(row: BenchmarkRow, currency: string): string {
  const unit = METRICS[row.metric]?.unit ?? "count";
  if (unit === "months") return row.p50 ? monthsFromMask(row.p50) : "—";
  const f = (v: number) => (unit === "cents" ? money(v, currency) : unit === "pct" ? `${Math.round(v * 100)}%` : unit === "rating" ? `${v.toFixed(1)}★` : count(v));
  const { p25, p50, p75 } = row;
  if (p25 != null && p75 != null && p25 !== p75) return unit === "pct" ? `${Math.round(p25 * 100)}–${f(p75)}` : `${f(p25)}–${f(p75)}`;
  const v = p50 ?? p25 ?? p75;
  return v == null ? "—" : f(v);
}

export function benchmarkSource(row: BenchmarkRow): string {
  const d = new Date(row.as_of + "T00:00:00Z");
  const when = d.toLocaleDateString("en-CA", { month: "short", year: "numeric", timeZone: "UTC" });
  return `${ESTIMATE_SOURCES.has(row.source) ? "est. · " : ""}${BENCHMARK_SOURCES[row.source] ?? row.source} · ${when}`;
}

// ---------------------------------------------------------------------------
// Value of a new client
// ---------------------------------------------------------------------------
export type ValueState = "real" | "owner" | "local_estimate";

export interface ValueEstimateRow {
  industry: string;
  geo_code: string;
  value_cents_low: number;
  value_cents_high: number;
  source: string;
  as_of: string;
}

export interface ClientValue {
  state: ValueState;
  /** what we multiply with: the owner's number, or the middle of the local range */
  cents: number;
  low?: number;
  high?: number;
  /** "est. · your value", "est. · typical physio, Langley" */
  label: string;
  source: string;
  /** may this value be sent to an ad platform? only real values, or estimates the owner approved */
  sendable: boolean;
}

export function clientValue(input: {
  ownerCents?: number | null;
  ownerSource?: "crm" | "owner" | "local_estimate" | null;
  estimates: ValueEstimateRow[];
  place: Place;
  industryLabel?: string | null;
  estimateApproved?: boolean;
}): ClientValue | null {
  const { ownerCents, ownerSource } = input;
  if (ownerCents && ownerCents > 0 && ownerSource === "crm") return { state: "real", cents: ownerCents, label: "Won $ · real", source: "Your CRM", sendable: true };
  if (ownerCents && ownerCents > 0 && ownerSource === "owner") return { state: "owner", cents: ownerCents, label: "est. · your value", source: "You told us", sendable: !!input.estimateApproved };
  const codes = (["city", "region", "country"] as GeoLevel[]).map((l) => geoCode(l, input.place)).filter(Boolean) as string[];
  for (const code of codes) {
    const row = input.estimates.filter((e) => e.industry === input.place.industry && e.geo_code === code).sort((a, b) => b.as_of.localeCompare(a.as_of))[0];
    if (row) {
      const where = input.place.city ?? input.place.region ?? input.place.country ?? "";
      return {
        state: "local_estimate",
        cents: Math.round((row.value_cents_low + row.value_cents_high) / 2),
        low: row.value_cents_low,
        high: row.value_cents_high,
        label: `est. · typical ${(input.industryLabel ?? input.place.industry ?? "business").toLowerCase()}${where ? `, ${where}` : ""}`,
        source: `${BENCHMARK_SOURCES[row.source] ?? row.source} · ${row.as_of.slice(0, 7)}`,
        sendable: !!input.estimateApproved,
      };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Imports (PaidMedia.ca, StatCan, Trends): CSV → validated rows
// ---------------------------------------------------------------------------
const HEADER = ["industry", "geo_level", "geo_code", "metric", "p25", "p50", "p75", "n", "source", "as_of"] as const;

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/**
 * Benchmark CSV with header: industry,geo_level,geo_code,metric,p25,p50,p75,n,source,as_of
 * Money in cents, rates as 0–1. Bad rows are reported, never guessed.
 */
export function parseBenchmarkCsv(csv: string): { rows: BenchmarkRow[]; errors: string[] } {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  const errors: string[] = [];
  const head = splitCsv(lines[0] ?? "").map((h) => h.toLowerCase());
  if (HEADER.some((h, i) => head[i] !== h)) return { rows: [], errors: [`header must be: ${HEADER.join(",")}`] };
  const rows: BenchmarkRow[] = [];
  lines.slice(1).forEach((line, i) => {
    const c = splitCsv(line);
    const num = (s: string | undefined) => (s === undefined || s === "" ? null : Number(s));
    const r: BenchmarkRow = { industry: c[0]!, geo_level: c[1] as GeoLevel, geo_code: c[2]!, metric: c[3]!, p25: num(c[4]), p50: num(c[5]), p75: num(c[6]), n: Number(c[7]), source: c[8]!, as_of: c[9]! };
    const bad =
      !r.industry ? "industry missing"
      : !LEVEL_ORDER.includes(r.geo_level) ? `geo_level "${c[1]}"`
      : !METRICS[r.metric] ? `unknown metric "${r.metric}"`
      : !BENCHMARK_SOURCES[r.source] ? `unknown source "${r.source}"`
      : !/^\d{4}-\d{2}-\d{2}$/.test(r.as_of) ? `as_of "${r.as_of}"`
      : [r.p25, r.p50, r.p75].some((v) => v !== null && !Number.isFinite(v)) ? "a value isn't a number"
      : r.p25 === null && r.p50 === null && r.p75 === null ? "no values"
      : r.p25 !== null && r.p75 !== null && r.p25 > r.p75 ? "p25 > p75"
      : !Number.isInteger(r.n) || r.n < 1 ? "n must be a whole number ≥ 1"
      : r.source === "sigmere_network" && r.n < 5 ? "network rows need n ≥ 5"
      : null;
    if (bad) errors.push(`line ${i + 2}: ${bad}`);
    else rows.push(r);
  });
  return { rows, errors };
}
