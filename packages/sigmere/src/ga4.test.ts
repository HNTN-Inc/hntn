import { test } from "node:test";
import assert from "node:assert/strict";
import { ga4Channel, ga4Day, parseBookingRows, suggestBookingEvents } from "./ga4.ts";

const R = (d: string[], n: string) => ({ dimensionValues: d.map((value) => ({ value })), metricValues: [{ value: n }] });

test("parseBookingRows: dates, blanks, campaign ids, summing", () => {
  const rows = parseBookingRows([
    R(["20261201", "google", "cpc", "Physio Langley", "123456789"], "2"),
    R(["20261201", "google", "cpc", "Physio Langley", "123456789"], "1"),
    R(["20261202", "(direct)", "(none)", "(not set)", "(not set)"], "3"),
    R(["bad", "google", "cpc", "x", "1"], "1"),
    R(["20261203", "google", "organic", "(organic)", "(not set)"], "0"),
  ]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { day: "2026-12-01", source: "google", medium: "cpc", campaign: "Physio Langley", campaign_id: "123456789", bookings: 3 });
  assert.deepEqual(rows[1], { day: "2026-12-02", source: "(direct)", medium: "(none)", campaign: "", campaign_id: null, bookings: 3 });
  assert.equal(ga4Day("20260105"), "2026-01-05");
  assert.equal(ga4Day("2026-01-05"), null);
});

test("ga4Channel maps to Sigmere channels", () => {
  assert.equal(ga4Channel("google", "cpc"), "google_ads");
  assert.equal(ga4Channel("google", "organic"), "google_organic");
  assert.equal(ga4Channel("google", "maps"), "google_maps");
  assert.equal(ga4Channel("facebook.com", "referral"), "meta_organic");
  assert.equal(ga4Channel("fb", "paid_social"), "meta_paid");
  assert.equal(ga4Channel("bing", "cpc"), "bing_ads");
  assert.equal(ga4Channel("(direct)", "(none)"), "direct");
  assert.equal(ga4Channel("chatgpt.com", "referral"), "ai_assistant");
  assert.equal(ga4Channel("someblog.ca", "referral"), "referral");
  assert.equal(ga4Channel("newsletter", "email"), "email");
});

test("suggestBookingEvents: finished bookings first, clicks never", () => {
  const s = suggestBookingEvents([
    { name: "page_view", count: 900 }, { name: "book_now_click", count: 80 }, { name: "purchase", count: 12 },
    { name: "booking_complete", count: 10 }, { name: "thank_you", count: 4 }, { name: "appointment_booked", count: 3 },
  ]);
  assert.deepEqual(s, ["booking_complete", "purchase", "thank_you", "appointment_booked"]);
});
