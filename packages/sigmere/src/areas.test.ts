import { test } from "node:test";
import assert from "node:assert/strict";
import { areaChange, areaReport, type AreaIn } from "./areas.ts";

const A = (code: string, cents: number, visits: number, booked: number, leads = booked): AreaIn => ({ code, cents, est: false, impr: 0, clicks: 0, visits, leads, booked, won: 0 });

test("area actions and waste banner match a hand calculation", () => {
  // total spend $1,000; total customers 10
  const r = areaReport(
    [
      A("V3A", 40_000, 200, 2), // 40% spend, 20% customers → gap +20 → Reduce
      A("V2Y", 20_000, 120, 6), // 20% spend, 60% customers → gap −40 → Boost
      A("V4N", 30_000, 90, 0), //  $300 > $150, 0 customers → Cut
      A("V1M", 10_000, 50, 2), //  10% spend, 20% customers → gap −10 → Boost
      A("V3S", 0, 45, 0), //       no spend, 45 visits → Untapped
      A("V4W", 0, 10, 0, 1), //    no spend, 10 visits → Hold
    ],
    { days: 30, outcomesKnown: true },
  );
  const by = Object.fromEntries(r.areas.map((a) => [a.code, a]));
  assert.equal(by.V3A!.action, "reduce");
  assert.ok(Math.abs(by.V3A!.gap - 20) < 1e-9);
  assert.equal(by.V2Y!.action, "boost");
  assert.equal(by.V4N!.action, "cut");
  assert.equal(by.V1M!.action, "boost");
  assert.equal(by.V3S!.action, "untapped");
  assert.equal(by.V4W!.action, "hold");
  // waste = the Cut areas only: $300 of $1,000 = 30%, 1 area
  assert.deepEqual(r.waste, { cents: 30_000, share: 0.3, n: 1 });
  // sorted by money at stake: Boost V2Y (40 pts × $1,000 = $400) first, then Cut V4N ($300), then Reduce V3A ($200)
  assert.deepEqual(r.areas.slice(0, 3).map((a) => a.code), ["V2Y", "V4N", "V3A"]);
  assert.equal(by.V3A!.costEach, 20_000);
  assert.equal(by.V4N!.costEach, null);
});

test("cut threshold scales with the date range; thin areas don't get Reduce/Boost", () => {
  // 7 days: threshold = $35. $40 with no customers is Cut.
  let r = areaReport([A("L6J", 4_000, 5, 0), A("L6H", 6_000, 5, 5)], { days: 7, outcomesKnown: true });
  assert.equal(r.areas.find((a) => a.code === "L6J")!.action, "cut");
  // L6H has all the customers but under 30 visits: Hold, marked thin
  const l6h = r.areas.find((a) => a.code === "L6H")!;
  assert.equal(l6h.action, "hold");
  assert.ok(l6h.thin);
  // 90 days: threshold = $450. $400 with no customers is not Cut.
  r = areaReport([A("L6J", 40_000, 5, 0), A("L6H", 60_000, 5, 5)], { days: 90, outcomesKnown: true });
  assert.notEqual(r.areas.find((a) => a.code === "L6J")!.action, "cut");
});

test("without outcomes, leads stand in for customers (and the unit says so)", () => {
  const r = areaReport([A("M5V", 20_000, 40, 0, 3)], { days: 30, outcomesKnown: false });
  assert.equal(r.unit, "leads");
  assert.equal(r.areas[0]!.customers, 3);
  assert.equal(r.waste, null);
  assert.match(areaChange({ ...r.areas[0]!, action: "cut" })!, /Exclude M5V/);
});

test("with fewer than 5 located customers nothing is Cut, Reduced or Boosted (not measured ≠ no customers)", () => {
  // e.g. spend synced from Google Ads, but the tag hasn't seen any leads yet
  const r = areaReport([A("V3A", 32_641, 0, 0), A("V1M", 17_499, 0, 0), A("V3S", 0, 45, 0)], { days: 42, outcomesKnown: false });
  assert.equal(r.ready, false);
  assert.equal(r.waste, null);
  assert.deepEqual(r.areas.map((a) => a.action).sort(), ["hold", "hold", "untapped"]);
});
