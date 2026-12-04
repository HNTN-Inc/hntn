import { test } from "node:test";
import assert from "node:assert/strict";
import { planLoop, clickConversion, conversionAdjustment, partialFailures, matchFor, valueIsReal, type LoopLead, type PriorUpload } from "./loop.ts";
import { adsDateTime, clickRows, conversionActionOps, fsaFromGeoName, formatCustomerId, googleAdsEnv, microsToCents, spendRows, adsErrorMessage } from "./google-ads.ts";

const now = new Date("2026-12-03T15:00:00Z");
const lead = (o: Partial<LoopLead> = {}): LoopLead => ({
  lead_id: "L1", ts: "2026-12-03T14:00:00Z", is_test: false, is_spam: false, dedupe_of: null, status: "new", outcome_source: "none",
  value_cents: null, value_state: null, booked_at: null, won_at: null, lost_at: null,
  click_id_type: "gclid", click_id: "G1", click_at: "2026-12-03T13:50:00Z", email_sha256: null, phone_sha256: null, consent: "unknown", ...o,
});

test("a fresh lead from an ad click uploads once, by click id", () => {
  const r = planLoop([lead()], [], { now });
  assert.equal(r.uploads.length, 1);
  assert.deepEqual([r.uploads[0]!.stage, r.uploads[0]!.match_type, r.uploads[0]!.order_id], ["lead", "click_id", "L1:lead"]);
  const again = planLoop([lead()], [{ lead_id: "L1", action: "lead", kind: "upload", status: "sent", value_cents: null }], { now });
  assert.equal(again.uploads.length, 0, "never twice");
});

test("test leads, spam and duplicates are never uploaded", () => {
  for (const o of [{ is_test: true }, { is_spam: true }, { dedupe_of: "L0" }]) assert.equal(planLoop([lead(o)], [], { now }).uploads.length, 0);
});

test("spam found after sending is retracted, once", () => {
  const sent: PriorUpload[] = [{ lead_id: "L1", action: "lead", kind: "upload", status: "sent", value_cents: null }];
  const r = planLoop([lead({ is_spam: true })], sent, { now });
  assert.deepEqual(r.adjustments.map((a) => [a.kind, a.stage, a.reason]), [["retract", "lead", "spam"]]);
  const done = planLoop([lead({ is_spam: true })], [...sent, { lead_id: "L1", action: "lead", kind: "retract", status: "sent", value_cents: null }], { now });
  assert.equal(done.adjustments.length, 0);
});

test("no click id → enhanced with hashes; consent refused → skipped; nothing → skipped with a reason", () => {
  const e = planLoop([lead({ click_id: null, click_id_type: null, email_sha256: "h" })], [], { now });
  assert.equal(e.uploads[0]!.match_type, "enhanced");
  const d = planLoop([lead({ consent: "denied", email_sha256: "h" })], [], { now });
  assert.equal(d.uploads.length, 0);
  assert.match(d.skipped[0]!.reason, /said no/);
  const n = planLoop([lead({ click_id: null, click_id_type: null })], [], { now });
  assert.match(n.skipped[0]!.reason, /Not from a Google ad click/);
});

test("clicks older than 90 days fall back to hashes", () => {
  assert.equal(matchFor(lead({ click_at: "2026-08-01T00:00:00Z" }), now).match, "none");
  assert.equal(matchFor(lead({ click_at: "2026-08-01T00:00:00Z", phone_sha256: "p" }), now).match, "enhanced");
});

test("won: owner amount is sent; an estimate waits for approval", () => {
  const won = { status: "won", booked_at: "2026-12-03T14:30:00Z", won_at: "2026-12-03T14:40:00Z", value_cents: 45000, outcome_source: "owner" };
  const r = planLoop([lead(won)], [], { now });
  assert.deepEqual(r.uploads.map((u) => [u.stage, u.value_cents]), [["lead", null], ["booked", null], ["won", 45000]]);
  const est = planLoop([lead({ ...won, outcome_source: "none", value_state: "local_estimate" })], [], { now });
  assert.deepEqual(est.uploads.map((u) => u.stage), ["lead", "booked"]);
  assert.match(est.skipped[0]!.reason, /approval/);
  const ok = planLoop([lead({ ...won, outcome_source: "none", value_state: "local_estimate" })], [], { now, approvedEstimates: new Set(["L1"]) });
  assert.equal(ok.uploads.find((u) => u.stage === "won")!.value_cents, 45000);
  assert.equal(valueIsReal({ value_cents: 1, value_state: "local_estimate", outcome_source: "owner" }), false);
});

test("a changed won amount is restated; a cancelled job retracts booked and won", () => {
  const prior: PriorUpload[] = ["lead", "booked", "won"].map((a) => ({ lead_id: "L1", action: a, kind: "upload" as const, status: "sent", value_cents: a === "won" ? 40000 : null }));
  const base = { booked_at: "2026-12-03T14:30:00Z", won_at: "2026-12-03T14:40:00Z", outcome_source: "owner" };
  const r = planLoop([lead({ ...base, status: "won", value_cents: 45000 })], prior, { now });
  assert.deepEqual(r.adjustments.map((a) => [a.kind, a.value_cents]), [["restate", 45000]]);
  const c = planLoop([lead({ ...base, status: "lost", lost_at: "2026-12-03T14:50:00Z", value_cents: 45000 })], prior, { now });
  assert.deepEqual(c.adjustments.map((a) => [a.kind, a.stage]), [["retract", "booked"], ["retract", "won"]]);
});

test("request bodies", () => {
  const l = lead({ consent: "granted" });
  const ctx = { actions: { lead: "customers/1/conversionActions/1", booked: "b", won: "w" }, currency: "CAD", leads: new Map([["L1", l]]) };
  const [u] = planLoop([l], [], { now }).uploads;
  const body = clickConversion(u!, ctx);
  assert.equal(body.gclid, "G1");
  assert.equal(body.conversionDateTime, "2026-12-03 14:00:00+00:00");
  assert.deepEqual(body.consent, { adUserData: "GRANTED" });
  const e = lead({ click_id: null, click_id_type: null, email_sha256: "e", phone_sha256: "p" });
  const [ue] = planLoop([e], [], { now }).uploads;
  assert.deepEqual(clickConversion(ue!, { ...ctx, leads: new Map([["L1", e]]) }).userIdentifiers, [{ hashedEmail: "e" }, { hashedPhoneNumber: "p" }]);
  const adj = conversionAdjustment({ lead_id: "L1", stage: "won", kind: "restate", order_id: "L1:won", value_cents: 12345, reason: "" }, ctx, now);
  assert.deepEqual(adj.restatementValue, { adjustedValue: 123.45, currencyCode: "CAD" });
  assert.equal(adj.adjustmentType, "RESTATEMENT");
});

test("partial failures map to the operation index", () => {
  const m = partialFailures({ partialFailureError: { details: [{ errors: [{ message: "The click is too old.", location: { fieldPathElements: [{ fieldName: "conversions", index: 2 }] } }] }] } });
  assert.equal(m.get(2), "The click is too old.");
});

test("google-ads helpers", () => {
  assert.equal(formatCustomerId("8466169301"), "846-616-9301");
  assert.equal(microsToCents("12340000"), 1234);
  assert.equal(adsDateTime(new Date("2026-01-02T03:04:05Z")), "2026-01-02 03:04:05+00:00");
  assert.equal(fsaFromGeoName("L6J"), "L6J");
  assert.equal(fsaFromGeoName("Oakville"), null);
  assert.deepEqual(spendRows([{ segments: { date: "2026-12-01" }, campaign: { id: "9", name: "Search" }, metrics: { costMicros: "5000000", clicks: "3", impressions: "40", conversions: 1 } }]),
    [{ date: "2026-12-01", campaign_id: "9", campaign_name: "Search", spend_cents: 500, impressions: 40, clicks: 3, platform_conversions: 1 }]);
  assert.equal(clickRows([{ clickView: { gclid: "G", keywordInfo: { text: "plumber" } }, segments: { date: "2026-12-01" }, campaign: { id: "1" } }])[0]!.keyword, "plumber");
  assert.equal(clickRows([{ clickView: {} }]).length, 0);
  assert.equal(conversionActionOps("CAD").length, 3);
  assert.deepEqual(googleAdsEnv({}).missing, ["GOOGLE_ADS_DEVELOPER_TOKEN", "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET"]);
  assert.equal(googleAdsEnv({ GOOGLE_ADS_DEVELOPER_TOKEN: "d", GOOGLE_OAUTH_CLIENT_ID: "c", GOOGLE_OAUTH_CLIENT_SECRET: "s", GOOGLE_ADS_LOGIN_CUSTOMER_ID: "951-192-9411" }).env!.loginCustomerId, "9511929411");
  assert.equal(adsErrorMessage({ error: { message: "x", details: [{ errors: [{ message: "Auth failed", errorCode: { authorizationError: "USER_PERMISSION_DENIED" } }] }] } }), "Auth failed (USER_PERMISSION_DENIED)");
});

test("days are in the account's time zone", async () => {
  const { dayIn, lastDays } = await import("./google-ads.ts");
  const t = new Date("2026-12-04T01:43:00Z"); // 5:43 pm Dec 3 in Vancouver
  assert.equal(dayIn(t, "America/Vancouver"), "2026-12-03");
  assert.equal(dayIn(t, null), "2026-12-04");
  assert.deepEqual(lastDays(t, 3, "America/Vancouver"), ["2026-12-03", "2026-12-02", "2026-12-01"]);
});
