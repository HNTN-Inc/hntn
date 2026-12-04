import { test } from "node:test";
import assert from "node:assert/strict";
import { filterRange, filtersToQuery, parseFilters, rpcFilters, unsupported, withFilters } from "./filters.ts";

test("defaults: last 30 days, all traffic, no dims, short URL", () => {
  const f = parseFilters({});
  assert.equal(f.range, "30");
  assert.equal(f.q, "all");
  assert.deepEqual(f.dims, {});
  assert.equal(filtersToQuery(f).toString(), "");
  assert.deepEqual(rpcFilters(f), {});
});

test("round-trips every key through the URL", () => {
  const qs = "range=7&cmp=1&q=ads&plat=google&camp=123&kw=physio+near+me&dev=phone&lp=%2Fphysio&area=V3A&vis=new&site=lp.example.com";
  const f = parseFilters(new URLSearchParams(qs));
  assert.equal(f.range, "7");
  assert.equal(f.cmp, true);
  assert.equal(f.dims.kw, "physio near me");
  assert.equal(parseFilters(filtersToQuery(f)).dims.lp, "/physio");
  assert.deepEqual(parseFilters(filtersToQuery(f)), f);
  assert.equal(rpcFilters(f).q, "ads");
});

test("old ?compare=1 and bad values", () => {
  assert.equal(parseFilters({ compare: "1" }).cmp, true);
  assert.equal(parseFilters({ range: "12" }).range, "30");
  assert.equal(parseFilters({ q: "nope" }).q, "all");
  assert.equal(parseFilters({ vis: "maybe" }).dims.vis, undefined);
  assert.equal(parseFilters({ range: "custom", from: "2026-02-01", to: "2026-01-01" }).range, "30");
});

test("custom and this-year ranges; compare is the same length before", () => {
  const c = filterRange(parseFilters({ from: "2026-11-01", to: "2026-11-30" }));
  assert.equal(c.from.toISOString(), "2026-11-01T00:00:00.000Z");
  assert.equal(c.to.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(c.days, 30);
  assert.equal(c.prevFrom.toISOString(), "2026-10-02T00:00:00.000Z");
  const y = filterRange(parseFilters({ range: "year" }), new Date("2026-12-04T12:00:00Z"));
  assert.equal(y.from.toISOString(), "2026-01-01T00:00:00.000Z");
});

test("links carry filters and keep their own params", () => {
  assert.equal(withFilters("/s/sources?tab=map", { q: "ads", camp: "9" }), "/s/sources?q=ads&camp=9&tab=map");
  assert.equal(withFilters("/s/overview", {}), "/s/overview");
});

test("spend widgets can't honour page-level filters", () => {
  assert.deepEqual(unsupported(parseFilters({ dev: "phone", plat: "google" }), "spend"), ["dev"]);
  assert.deepEqual(unsupported(parseFilters({ dev: "phone" }), "visits"), []);
});
