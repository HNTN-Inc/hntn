import { test } from "node:test";
import assert from "node:assert/strict";
import { busiestTimes, change, channelLabel, costPer, funnel, parseRange } from "./report.ts";

test("ranges: 7/30/90, default 30, previous period of the same length", () => {
  const now = new Date("2026-12-04T00:00:00Z");
  const r = parseRange({ range: "7", compare: "1" }, now);
  assert.equal(r.days, 7);
  assert.equal(r.compare, true);
  assert.equal(r.from.toISOString(), "2026-11-27T00:00:00.000Z");
  assert.equal(r.prevFrom.toISOString(), "2026-11-20T00:00:00.000Z");
  assert.equal(parseRange({ range: "12" }, now).days, 30);
  assert.equal(parseRange({}, now).compare, false);
});

test("change and cost per: null instead of dividing by zero", () => {
  assert.equal(change(15, 10), 0.5);
  assert.equal(change(5, 0), null);
  assert.equal(costPer(30000, 4), 7500);
  assert.equal(costPer(null, 4), null);
  assert.equal(costPer(30000, 0), null);
});

test("funnel: biggest drop is the weakest step with 5+ people before it", () => {
  const { steps, biggestDrop } = funnel({ visits: 200, engaged: 120, reached_out: 12, leads: 9, booked: 4, won: 2, outcomesKnown: true });
  assert.equal(steps[2]!.rate, 0.1);
  assert.equal(biggestDrop?.key, "reached_out");
});

test("funnel: booked and won are unknown (not zero) until outcomes are recorded", () => {
  const { steps, biggestDrop } = funnel({ visits: 50, engaged: 30, reached_out: 10, leads: 8, booked: 0, won: 0, outcomesKnown: false });
  assert.equal(steps[4]!.n, null);
  assert.equal(steps[5]!.n, null);
  assert.notEqual(biggestDrop?.key, "booked");
});

test("busiest times and labels", () => {
  const h = Array(24).fill(0);
  h[10] = 5;
  assert.deepEqual(busiestTimes(h, [1, 4, 0, 0, 0, 0, 0]), { hour: 10, day: 2 });
  assert.deepEqual(busiestTimes(Array(24).fill(0), Array(7).fill(0)), { hour: null, day: null });
  assert.equal(channelLabel("google_maps"), "Google Maps");
});
