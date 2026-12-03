import { test } from "node:test";
import assert from "node:assert/strict";
import { clientValue, formatBenchmark, benchmarkSource, parseBenchmarkCsv, pickBenchmark, type BenchmarkRow } from "./benchmarks.ts";

const row = (o: Partial<BenchmarkRow>): BenchmarkRow => ({ industry: "physio", geo_level: "region", geo_code: "BC", metric: "cpc", p25: 310, p50: 450, p75: 680, n: 40, source: "paidmedia", as_of: "2026-11-01", ...o });
const place = { industry: "physio", city: "Langley", region: "BC", country: "CA", fsa: "V2Y" };

test("most local benchmark wins, newest first", () => {
  const rows = [row({}), row({ geo_level: "city", geo_code: "bc:langley", p25: 290 }), row({ geo_level: "country", geo_code: "CA" }), row({ geo_level: "city", geo_code: "bc:langley", p25: 100, as_of: "2025-01-01" })];
  assert.equal(pickBenchmark(rows, "cpc", place)?.p25, 290);
  assert.equal(pickBenchmark(rows, "cpc", { ...place, city: "Surrey" })?.geo_level, "region");
  assert.equal(pickBenchmark(rows, "monthly_searches", place), null, "missing = null, shown as —");
});

test("industry 'all' covers census data", () => {
  const rows = [row({ industry: "all", metric: "households", geo_level: "fsa", geo_code: "V2Y", p25: null, p50: 41200, p75: null, source: "statcan" })];
  assert.equal(pickBenchmark(rows, "households", place)?.p50, 41200);
});

test("network rates under 5 businesses are never used", () => {
  const rows = [row({ metric: "visit_to_lead", source: "sigmere_network", n: 4, p25: 0.02, p75: 0.05 })];
  assert.equal(pickBenchmark(rows, "visit_to_lead", place), null);
});

test("formatting and source labels", () => {
  assert.equal(formatBenchmark(row({})), "~$3.10–$6.80", "PaidMedia.ca planning numbers are estimates");
  assert.equal(formatBenchmark(row({ source: "keyword_planner" })), "$3.10–$6.80");
  assert.equal(formatBenchmark(row({ metric: "busiest_months", source: "keyword_planner", p25: null, p50: 52, p75: null })), "Mar, May, Jun");
  assert.equal(formatBenchmark(row({ metric: "lead_to_booked", source: "sigmere_network", n: 5, p25: 0.35, p75: 0.45 })), "35–45%");
  assert.equal(formatBenchmark(row({ metric: "competitors", source: "google_places", p25: null, p50: 23, p75: null })), "23");
  assert.equal(benchmarkSource(row({})), "est. · PaidMedia.ca · Nov 2026");
  assert.equal(benchmarkSource(row({ source: "statcan" })), "Statistics Canada · Nov 2026");
});

test("value states: real > owner > local estimate, always labelled", () => {
  const est = [{ industry: "physio", geo_code: "BC", value_cents_low: 40000, value_cents_high: 80000, source: "paidmedia", as_of: "2026-11-01" }];
  assert.equal(clientValue({ ownerCents: 90000, ownerSource: "crm", estimates: est, place })?.state, "real");
  const own = clientValue({ ownerCents: 75000, ownerSource: "owner", estimates: est, place })!;
  assert.deepEqual([own.state, own.label, own.sendable], ["owner", "est. · your value", false]);
  const local = clientValue({ estimates: est, place, industryLabel: "Physio" })!;
  assert.deepEqual([local.state, local.cents, local.label, local.sendable], ["local_estimate", 60000, "est. · typical physio, Langley", false]);
  assert.equal(clientValue({ estimates: est, place, estimateApproved: true })?.sendable, true);
  assert.equal(clientValue({ estimates: [], place }), null);
});

test("CSV import validates instead of guessing", () => {
  const ok = parseBenchmarkCsv("industry,geo_level,geo_code,metric,p25,p50,p75,n,source,as_of\nphysio,region,BC,cpc,310,450,680,40,paidmedia,2026-11-01");
  assert.equal(ok.rows.length, 1);
  assert.deepEqual(ok.errors, []);
  const bad = parseBenchmarkCsv("industry,geo_level,geo_code,metric,p25,p50,p75,n,source,as_of\nphysio,region,BC,cpc,700,450,310,40,paidmedia,2026-11-01\nphysio,town,BC,cpc,1,2,3,4,paidmedia,2026-11-01\nphysio,region,BC,visit_to_lead,0.1,,0.2,3,sigmere_network,2026-11-01");
  assert.equal(bad.rows.length, 0);
  assert.equal(bad.errors.length, 3);
  assert.ok(parseBenchmarkCsv("a,b\n1,2").errors[0]?.startsWith("header"));
});
