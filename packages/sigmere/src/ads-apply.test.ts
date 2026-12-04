import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPlan, fmtMod, planHash, planOperations, undoOperations, type CampaignInfo } from "./ads-apply.ts";

const campaigns = new Map<string, CampaignInfo>([
  ["1", { id: "1", name: "Search – Oakville", status: "ENABLED", channel: "SEARCH", bidding: "MANUAL_CPC" }],
  ["2", { id: "2", name: "PMax", status: "ENABLED", channel: "PERFORMANCE_MAX", bidding: "MAXIMIZE_CONVERSIONS" }],
]);
const geo = new Map([["L6J", "geoTargetConstants/9000001"], ["L6H", "geoTargetConstants/9000002"], ["L6K", "geoTargetConstants/9000003"]]);

test("cut excludes on every campaign that spent; never twice", () => {
  const p = buildPlan({
    changes: [{ code: "L6J", action: "cut", gap_pts: 12 }],
    campaignsByCode: new Map([["L6J", ["1", "2"]]]),
    campaigns, geo,
    criteria: [{ campaignId: "2", resourceName: "customers/1/campaignCriteria/2~5", geo: "geoTargetConstants/9000001", negative: true, bidModifier: null }],
  });
  assert.equal(p.ops.length, 1);
  assert.equal(p.ops[0]!.kind, "exclude");
  assert.equal(p.skipped[0]!.why, "Already excluded.");
  assert.deepEqual(planOperations("123", p)[0], { create: { campaign: "customers/123/campaigns/1", negative: true, location: { geoTargetConstant: "geoTargetConstants/9000001" } } });
});

test("reduce/boost only with manual bidding on an area targeted on its own; untapped never", () => {
  const p = buildPlan({
    changes: [
      { code: "L6H", action: "reduce", gap_pts: 4 },   // −20%
      { code: "L6K", action: "boost", gap_pts: -5 },   // +15%, but not targeted on its own
      { code: "L6J", action: "untapped", gap_pts: 0 },
    ],
    campaignsByCode: new Map([["L6H", ["1", "2"]], ["L6K", ["1"]]]),
    campaigns, geo,
    criteria: [{ campaignId: "1", resourceName: "customers/1/campaignCriteria/1~7", geo: "geoTargetConstants/9000002", negative: false, bidModifier: 1.1 }],
  });
  assert.equal(p.ops.length, 1);
  const op = p.ops[0]!;
  assert.ok(op.kind === "bid" && op.before === 1.1 && op.after === 0.88);
  assert.equal(fmtMod(0.88), "−12%");
  assert.equal(p.skipped.length, 3); // PMax automated bidding, L6K not targeted, untapped
  assert.ok(p.skipped.some((s) => s.why.includes("automated bidding")));
  assert.ok(p.skipped.some((s) => s.why.includes("widens")));
});

test("undo reverses exactly; hash is order-independent", () => {
  assert.deepEqual(undoOperations([
    { kind: "exclude", label: "x", resourceName: "customers/1/campaignCriteria/1~9" },
    { kind: "bid", label: "b", resourceName: "customers/1/campaignCriteria/1~7", before: 1.1, after: 0.88 },
  ]), [
    { remove: "customers/1/campaignCriteria/1~9" },
    { update: { resourceName: "customers/1/campaignCriteria/1~7", bidModifier: 1.1 }, updateMask: "bidModifier" },
  ]);
  const a = { kind: "exclude" as const, code: "A", campaignId: "1", campaignName: "c", geo: "g1", label: "" };
  const b = { kind: "exclude" as const, code: "B", campaignId: "2", campaignName: "c", geo: "g2", label: "" };
  assert.equal(planHash({ ops: [a, b], skipped: [] }), planHash({ ops: [b, a], skipped: [] }));
  assert.notEqual(planHash({ ops: [a], skipped: [] }), planHash({ ops: [b], skipped: [] }));
});

test("an unset bid adjustment (Google reports 0) counts as +0%, never as a floor", () => {
  const p = buildPlan({
    changes: [{ code: "L6H", action: "reduce", gap_pts: 4 }],
    campaignsByCode: new Map([["L6H", ["1"]]]),
    campaigns, geo,
    criteria: [{ campaignId: "1", resourceName: "customers/1/campaignCriteria/1~7", geo: "geoTargetConstants/9000002", negative: false, bidModifier: 0 }],
  });
  const op = p.ops[0]!;
  assert.ok(op.kind === "bid" && op.before === 1 && op.after === 0.8);
});
