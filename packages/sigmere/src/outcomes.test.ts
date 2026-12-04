import { test } from "node:test";
import assert from "node:assert/strict";
import { askDue, askEmail, ghlOutcome, sgVidFrom, contactHashes, newAskToken } from "./outcomes.ts";
import { sha256Hex } from "./hash.ts";

test("GHL: status first, then stage names; open with an unknown stage is nothing", () => {
  assert.deepEqual(ghlOutcome({ id: "1", status: "won", monetaryValue: 450 }, null), { stage: "won", value_cents: 45000 });
  assert.deepEqual(ghlOutcome({ id: "1", status: "abandoned" }, "Booked"), { stage: "lost", value_cents: null });
  assert.deepEqual(ghlOutcome({ id: "1", status: "open" }, "Appointment Booked"), { stage: "booked", value_cents: null });
  assert.deepEqual(ghlOutcome({ id: "1", status: "open" }, "No Show"), { stage: "lost", value_cents: null });
  assert.equal(ghlOutcome({ id: "1", status: "open" }, "New Lead"), null);
  assert.equal(ghlOutcome({ id: "1", status: "won", monetaryValue: 0 }, null)!.value_cents, null, "no amount is not $0");
});

test("GHL: sg_vid and hashes", async () => {
  assert.equal(sgVidFrom({ id: "c", customFields: [{ id: "x", value: "nope" }, { id: "f", value: " v123 " }] }, new Set(["f"])), "v123");
  const h = await contactHashes({ email: "Jo.Ann@Gmail.com", phone: "(905) 555-0100" });
  assert.equal(h.email_sha256, await sha256Hex("joann@gmail.com"));
  assert.equal(h.phone_sha256, await sha256Hex("+19055550100"));
});

test("owner asks at 1, 3, 14 days, then unknown after 21", () => {
  const ts = "2026-12-01T12:00:00Z";
  const at = (d: number) => new Date(Date.parse(ts) + d * 86_400_000);
  assert.equal(askDue(ts, 0, at(0.5)), null);
  assert.equal(askDue(ts, 0, at(1)), "ask");
  assert.equal(askDue(ts, 1, at(2)), null);
  assert.equal(askDue(ts, 1, at(3)), "ask");
  assert.equal(askDue(ts, 2, at(14)), "ask");
  assert.equal(askDue(ts, 3, at(20)), null);
  assert.equal(askDue(ts, 3, at(21)), "give_up");
});

test("ask email: first name only, escaped, one-tap links", async () => {
  const m = askEmail({ business: "Annie's <Place>", who: "Sarah Smith", channel: "Google", kind: "call", ts: "2026-12-01T15:00:00Z", timezone: "America/Toronto", link: "https://app.sigmere.com/o/T", asks: 0 });
  assert.equal(m.subject, "Did Sarah (Google, Tue) book?");
  assert.ok(!m.text.includes("Smith"));
  assert.ok(m.html.includes("Annie&#39;s &lt;Place&gt;"));
  assert.ok(m.html.includes("/o/T?a=won"));
  const t = await newAskToken();
  assert.equal(t.hash, await sha256Hex(t.token));
  assert.match(t.token, /^[A-Za-z0-9_-]{32}$/);
});
