import { test } from "node:test";
import assert from "node:assert/strict";
import { buildVisits, creditLine, gapLabel, journeyChips, leakOf, pageName, sharedCredit, storySentence, type EventIn, type SessionIn } from "./customers.ts";

const S = (id: string, at: string, end: string, channel: string, extra: Partial<SessionIn> = {}): SessionIn => ({
  id, visitor_id: "v", started_at: at, ended_at: end, pages: 1, engaged_ms: 47_000, device: "phone", channel, platform: null, campaign_id: null, keyword: null, ...extra,
});
const E = (session_id: string, ts: string, type: string, path: string | null = null, props: Record<string, unknown> = {}): EventIn => ({ session_id, ts, type, path, props });

// The design's example: Instagram ad (left) → 2 days later search (form ✕ Phone) → next day Google Ads (booked) → paid.
const sessions = [
  S("s1", "2026-11-02T19:42:00Z", "2026-11-02T19:42:47Z", "meta_paid"),
  S("s2", "2026-11-04T12:10:00Z", "2026-11-04T12:13:05Z", "google_organic", { pages: 4, engaged_ms: 185_000 }),
  S("s3", "2026-11-05T09:05:00Z", "2026-11-05T09:06:00Z", "google_ads", { pages: 2, engaged_ms: 58_000 }),
];
const events = [
  E("s1", "2026-11-02T19:42:00Z", "pageview", "/"),
  E("s1", "2026-11-02T19:42:30Z", "scroll", "/", { d: 25 }),
  E("s2", "2026-11-04T12:10:00Z", "pageview", "/"),
  E("s2", "2026-11-04T12:10:20Z", "pageview", "/services/physio"),
  E("s2", "2026-11-04T12:11:30Z", "pageview", "/pricing"),
  E("s2", "2026-11-04T12:12:25Z", "form_start", "/pricing"),
  E("s2", "2026-11-04T12:12:50Z", "form_field_exit", "/pricing", { fl: "Phone" }),
  E("s3", "2026-11-05T09:05:00Z", "pageview", "/physio-langley"),
  E("s3", "2026-11-05T09:05:40Z", "booking_click", "/physio-langley"),
  E("s3", "2026-11-05T09:05:58Z", "booking_confirm", "/physio-langley"),
];

test("visits: pages with time, form quits, what they did", () => {
  const v = buildVisits(sessions, events);
  assert.equal(v.length, 3);
  assert.equal(v[0]!.pages[0]!.ms, 47_000);
  assert.equal(v[0]!.maxScroll, 25);
  assert.equal(v[0]!.acted, null);
  assert.deepEqual(v[1]!.pages.map((p) => p.ms), [20_000, 70_000, 95_000]);
  assert.equal(v[1]!.pages[1]!.type, "service");
  assert.equal(v[1]!.formQuit, "Phone");
  assert.equal(v[2]!.acted, "booking");
  assert.ok(v[2]!.pages[0]!.did.includes("Booked"));
});

test("chips: left, form quit, outcome", () => {
  const v = buildVisits(sessions, events);
  const chips = journeyChips(v, { kind: "lead", lead: "booking", status: "won" });
  assert.deepEqual(chips.map((c) => `${c.tone}:${c.t}`), [
    "page:Meta ad", "left:left", "page:Google search", "left:form ✕ Phone", "page:Google Ads", "ok:booked", "ok:paid",
  ]);
  const dropped = journeyChips(v.slice(0, 2), { kind: "dropped" });
  assert.deepEqual(dropped.map((c) => c.t), ["Meta ad", "left", "Google search", "form ✕ Phone"]);
});

test("chips: long journeys keep first visit, +N, and the end", () => {
  const many = Array.from({ length: 8 }, (_, i) => S(`x${i}`, `2026-11-0${i + 1}T10:00:00Z`, `2026-11-0${i + 1}T10:01:00Z`, i === 7 ? "google_ads" : "direct"));
  const chips = journeyChips(buildVisits(many, []), { kind: "lead", lead: "call", status: "new" }, 7);
  assert.ok(chips.length <= 7, String(chips.length));
  assert.equal(chips[0]!.t, "Direct");
  assert.match(chips[2]!.t, /^\+\d visits$/);
  assert.equal(chips[chips.length - 1]!.t, "call");
  assert.equal(chips[chips.length - 2]!.t, "Google Ads");
});

test("credit: started by → closed by, shared evenly", () => {
  assert.equal(creditLine(["meta_paid", "google_organic", "google_ads"]), "Meta ad → Google Ads");
  assert.equal(creditLine(["google_ads", "google_ads"]), "Google Ads");
  assert.equal(creditLine([]), "—");
  const c = sharedCredit(["meta_paid", "google_ads", "google_ads", "direct"]);
  assert.equal(c.length, 3);
  assert.ok(Math.abs(c.reduce((s, x) => s + x.share, 0) - 1) < 1e-9);
  assert.ok(c.find((x) => x.channel === "meta_paid")!.started);
  assert.ok(c.find((x) => x.channel === "direct")!.closed);
});

test("gaps and story", () => {
  assert.equal(gapLabel("2026-11-02T19:42:47Z", "2026-11-04T12:10:00Z"), "2 days later");
  assert.equal(gapLabel("2026-11-04T12:13:05Z", "2026-11-05T09:05:00Z"), "next day");
  assert.equal(gapLabel("2026-11-04T12:00:00Z", "2026-11-04T15:00:00Z"), "3 hours later");
  const v = buildVisits(sessions, events);
  const s = storySentence(v, { kind: "lead", lead: "booking", status: "won" }, { valueCents: 12000, money: (c) => `$${c / 100}` });
  assert.equal(
    s,
    "They first came from a Meta ad on a phone and left after 47 s. 2 days later, they came back from Google search and quit the form at Phone. Next day, they came back from Google Ads and booked. They paid $120.",
  );
  assert.match(storySentence([], { kind: "lead", lead: "other", status: "won", offline: "walk_in" }), /offline/);
});

test("health-sensitive sites show generic page names", () => {
  assert.equal(pageName({ path: "/services/pelvic-floor", type: "service" }, true), "Service page");
  assert.equal(pageName({ path: "/x", type: null }, true), "A page");
  assert.equal(pageName({ path: "/services/pelvic-floor", type: "service" }, false), "Service · /services/pelvic-floor");
});

test("which step a visit leaked at", () => {
  const v = buildVisits(sessions, events);
  assert.equal(leakOf(v[0]!), "saw_service"); // 47 s counts as staying; they left before seeing a service
  assert.equal(leakOf(v[1]!), "done");
  assert.equal(leakOf(v[2]!), null);
});

test("soft booking leads: a booking click is never shown as booked", () => {
  const v = buildVisits(sessions, events);
  const chips = journeyChips(v, { kind: "lead", lead: "booking", status: "new", soft: true });
  assert.equal(chips[chips.length - 1]!.t, "clicked book");
  assert.ok(!chips.some((c) => c.t === "booked"));
  const s = storySentence(v, { kind: "lead", lead: "booking", status: "new", soft: true });
  assert.match(s, /clicked to book/);
  assert.doesNotMatch(s, /and booked\./);
  // once an outcome says they booked, it shows
  const confirmed = journeyChips(v, { kind: "lead", lead: "booking", status: "booked", soft: true });
  assert.ok(confirmed.some((c) => c.t === "booked"));
});
