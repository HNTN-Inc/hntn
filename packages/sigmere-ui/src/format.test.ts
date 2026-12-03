import { test } from "node:test";
import assert from "node:assert/strict";
import { display, fmtMoney, sumRevenue, valueStateLabel } from "./format.ts";

test("missing shows a dash and what unlocks it", () => {
  assert.deepEqual(display({ value: null, source: "Google Ads", unlock: "Connect Google Ads" }), {
    text: "—",
    note: "Connect Google Ads to see this",
  });
});

test("estimates show ~ and est.", () => {
  const d = display({ value: 42, source: "typical physio, Oakville", estimate: true });
  assert.equal(d.text, "~42");
  assert.equal(d.note, "est. · typical physio, Oakville");
});

test("money formats in CAD", () => {
  assert.equal(fmtMoney(12345), "$123");
  assert.equal(fmtMoney(4250), "$42.5");
});

test("revenue states are never mixed", () => {
  assert.throws(() => sumRevenue([{ cents: 1, state: "real" }, { cents: 1, state: "owner" }]));
  assert.deepEqual(sumRevenue([{ cents: 1, state: "real" }, { cents: 2, state: "real" }]), { cents: 3, state: "real" });
  assert.equal(valueStateLabel("local_estimate", { industry: "physio", city: "Oakville" }), "est. · typical physio, Oakville");
});
