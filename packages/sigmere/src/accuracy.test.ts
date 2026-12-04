import { test } from "node:test";
import assert from "node:assert/strict";
import {
  badgeText, countDuplicates, crmWebsiteLead, dedupeTruth, gateOpen, meetsTargets, missCause, nextState, parseInboxEmail,
  reconcile, scorecard, weekStart, type Scorecard, type SgLead, type TruthLead,
} from "./accuracy.ts";
import { sha256Hex } from "./hash.ts";

const now = new Date("2026-12-04T15:00:00Z");
const T = (o: Partial<TruthLead> = {}): TruthLead => ({ id: "t1", source: "crm", ts: "2026-12-03T14:05:00Z", kind: "form", email_sha256: null, phone_sha256: null, sg_vid: null, ...o });
const L = (o: Partial<SgLead> = {}): SgLead => ({
  id: "l1", ts: "2026-12-03T14:00:00Z", kind: "form", visitor_id: "v1", email_sha256: null, phone_sha256: null,
  is_test: false, is_spam: false, spam_reason: null, dedupe_of: null, channel: "google_ads", ...o,
});

test("match by visitor id first, then email, then phone", () => {
  const leads = [L({ id: "a", visitor_id: "v9", email_sha256: "E" }), L({ id: "b", visitor_id: "v1", phone_sha256: "P" })];
  assert.deepEqual(reconcile([T({ sg_vid: "v1", email_sha256: "E" })], leads).map((m) => [m.lead_id, m.method]), [["b", "sg_vid"]]);
  assert.deepEqual(reconcile([T({ email_sha256: "E" })], leads).map((m) => [m.lead_id, m.method]), [["a", "email"]]);
  assert.deepEqual(reconcile([T({ phone_sha256: "P" })], leads).map((m) => [m.lead_id, m.method]), [["b", "phone"]]);
});

test("a lead is claimed once per source; outside the window doesn't match", () => {
  const leads = [L({ id: "a", email_sha256: "E" })];
  const r = reconcile([T({ id: "t1", email_sha256: "E" }), T({ id: "t2", email_sha256: "E", ts: "2026-12-03T14:30:00Z" })], leads);
  assert.equal(r.filter((m) => m.lead_id).length, 1);
  assert.equal(reconcile([T({ email_sha256: "E", ts: "2026-12-07T14:00:00Z" })], leads)[0]!.lead_id, null);
});

test("no identity: only a single form lead within 10 minutes matches", () => {
  assert.equal(reconcile([T({ source: "inbox" })], [L({ visitor_id: null })])[0]!.method, "time");
  assert.equal(reconcile([T({ source: "inbox" })], [L({ id: "a" }), L({ id: "b", ts: "2026-12-03T14:03:00Z" })])[0]!.lead_id, null, "two candidates: don't guess");
  assert.equal(reconcile([T({ source: "inbox", ts: "2026-12-03T15:00:00Z" })], [L()])[0]!.lead_id, null);
});

test("test truth only matches test leads; spam and wrong merges are misses", () => {
  assert.equal(reconcile([T({ source: "test", sg_vid: "v1" })], [L()])[0]!.lead_id, null);
  assert.equal(reconcile([T({ source: "test", sg_vid: "v1" })], [L({ is_test: true })])[0]!.lead_id, "l1");
  assert.equal(reconcile([T({ sg_vid: "v1" })], [L({ is_spam: true })])[0]!.discarded, "spam");
  assert.equal(reconcile([T({ sg_vid: "v1" })], [L({ dedupe_of: "gone" })])[0]!.discarded, "duplicate");
  // merged into another counted lead = still counted once
  assert.equal(reconcile([T({ sg_vid: "v1" })], [L({ id: "root", visitor_id: "v0" }), L({ dedupe_of: "root" })])[0]!.discarded, null);
  // a counted lead wins over a thrown-out one
  assert.equal(reconcile([T({ sg_vid: "v1" })], [L({ id: "s", is_spam: true }), L({ id: "k" })])[0]!.lead_id, "k");
});

test("CRM and inbox reporting the same person count once, CRM kept", () => {
  const { kept, sameAs } = dedupeTruth([T({ id: "i", source: "inbox", email_sha256: "E" }), T({ id: "c", source: "crm", email_sha256: "E" })]);
  assert.deepEqual(kept.map((k) => k.id), ["c"]);
  assert.equal(sameAs.get("i"), "c");
});

test("miss causes", () => {
  const c = { tagLiveAt: true, kind: "form", visitorSeen: true, formEvents: false, consentDenied: false, discarded: null } as const;
  assert.equal(missCause({ ...c, discarded: "spam" }), "marked_spam");
  assert.equal(missCause({ ...c, tagLiveAt: false }), "tag_not_installed");
  assert.equal(missCause({ ...c, kind: "call", visitorSeen: false }), "call_not_tracked");
  assert.equal(missCause({ ...c, visitorSeen: false }), "visitor_not_seen");
  assert.equal(missCause({ ...c, formEvents: true }), "submit_not_captured");
  assert.equal(missCause(c), "form_not_seen");
});

const sc = (o: Partial<Parameters<typeof scorecard>[0]> = {}) =>
  scorecard({ truth: [], matches: [], leads: [], ownerWeeks: [], tests: [], sessions: 0, unmeasurableSessions: 0, now, ...o });

test("scorecard: captured, sourced, spam let through, unmeasurable", () => {
  const truth = Array.from({ length: 10 }, (_, i) => T({ id: `t${i}`, sg_vid: `v${i}`, ts: `2026-12-0${1 + (i % 3)}T10:0${i}:00Z` }));
  const leads = Array.from({ length: 9 }, (_, i) => L({ id: `l${i}`, visitor_id: `v${i}`, ts: `2026-12-0${1 + (i % 3)}T10:0${i}:00Z`, channel: i === 0 ? null : "google_organic" }));
  leads.push(L({ id: "spam", visitor_id: "vx", is_spam: true, spam_reason: "marked by owner" }));
  const s = sc({ truth, matches: reconcile(truth, leads), leads, sessions: 200, unmeasurableSessions: 30, tests: [{ ran_at: "2026-12-01T00:00:00Z", ok: true }] });
  assert.equal(s.truth, 10);
  assert.equal(s.captured, 9);
  assert.equal(s.rates.captured, 0.9);
  assert.equal(s.checks.captured, false);
  assert.equal(s.rates.sourced, 8 / 9);
  assert.equal(s.spam_through, 1);
  assert.equal(s.rates.unmeasurable, 0.15);
  assert.equal(s.checks.test, true);
  assert.equal(meetsTargets(s), false);
});

test("scorecard: too little truth is unknown, not a pass", () => {
  const s = sc({ truth: [T({ sg_vid: "v1" })], leads: [L()], matches: reconcile([T({ sg_vid: "v1" })], [L()]) });
  assert.equal(s.checks.captured, null);
  assert.equal(meetsTargets(s), null);
});

test("scorecard: owner weekly totals stand in when there's no per-lead truth", () => {
  const s = sc({ ownerWeeks: [{ week_start: "2026-11-23", said: 4, counted: 3 }, { week_start: "2026-11-30", said: 3, counted: 5 }] });
  assert.deepEqual([s.truth, s.captured], [7, 6], "counting more than the owner said isn't extra credit");
  assert.equal(s.owner?.weeks, 2);
});

test("scorecard: a stale or failed test lead fails the check", () => {
  assert.equal(sc({ tests: [{ ran_at: "2026-11-20T00:00:00Z", ok: true }] }).checks.test, false);
  assert.equal(sc({ tests: [{ ran_at: "2026-12-03T00:00:00Z", ok: true }, { ran_at: "2026-12-04T00:00:00Z", ok: false }] }).checks.test, false);
});

test("duplicates: same person twice within 7 days", () => {
  const ls = [L({ id: "a", email_sha256: "E" }), L({ id: "b", visitor_id: "v2", email_sha256: "E", ts: "2026-12-05T10:00:00Z" }), L({ id: "c", visitor_id: "v3" })];
  assert.equal(countDuplicates(ls), 1);
  assert.equal(countDuplicates([L({ id: "a" }), L({ id: "b", ts: "2026-12-06T14:00:00Z" })]), 0, "same browser days apart is a new enquiry");
});

const met = (ok: boolean | null) => ({ checks: { captured: ok, sourced: ok, duplicates: ok, spam_through: ok, test: ok }, rates: { captured: ok ? 0.97 : 0.8 }, truth: 10 }) as unknown as Scorecard;
const hist = (n: number, m: boolean | null, state: "checking" | "accurate" | "degraded" = "checking") => Array.from({ length: n }, (_, i) => ({ day: `d${i}`, state, met: m }));

test("state: accurate only after 14 days held; slips to degraded; gate has 48 h grace", () => {
  assert.equal(nextState(met(true), hist(12, true)), "checking", "13 days isn't enough");
  assert.equal(nextState(met(true), hist(13, true)), "accurate");
  assert.equal(nextState(met(true), [...hist(12, true), { day: "x", state: "checking", met: null }]), "checking");
  assert.equal(nextState(met(false), hist(13, true, "accurate")), "degraded");
  assert.equal(nextState(met(true), hist(3, false, "degraded")), "degraded", "stays degraded until 14 days held again");
  assert.equal(nextState(met(false), hist(13, false)), "checking", "never accurate yet");
  assert.equal(gateOpen("accurate", null, now), true);
  assert.equal(gateOpen("checking", null, now), false);
  assert.equal(gateOpen("degraded", "2026-12-03T16:00:00Z", now), true);
  assert.equal(gateOpen("degraded", "2026-12-02T14:00:00Z", now), false);
});

test("badge never says Accurate unless it is", () => {
  assert.equal(badgeText("accurate", null), "Accurate ✓");
  assert.equal(badgeText("checking", met(false)), "Checking accuracy · 80% of leads captured so far");
  assert.equal(badgeText("checking", null), "Checking accuracy · needs a source of real leads");
  assert.equal(badgeText("degraded", met(false)), "Accuracy slipped · 80% of leads captured");
});

test("inbox: a form notification becomes hashes; the site's and system addresses aren't the lead", async () => {
  const r = await parseInboxEmail({
    from: "WordPress <wordpress@acmeplumbing.ca>", to: ["k7x@in.sigmere.com"], subject: "New form submission", siteDomain: "acmeplumbing.ca",
    text: "Name: Jo Smith\nEmail: Jo.Smith@Gmail.com\nPhone: (416) 555-0199\nsg_vid: v_abc12345XYZ\nSent from info@acmeplumbing.ca",
  });
  assert.equal(r.kind, "lead");
  assert.equal(r.email_sha256, await sha256Hex("josmith@gmail.com"));
  assert.equal(r.phone_sha256, await sha256Hex("+14165550199"));
  assert.equal(r.sg_vid, "v_abc12345XYZ");
});

test("inbox: html bodies, forwarding confirmations and unrelated mail", async () => {
  const h = await parseInboxEmail({ from: "x@y.com", to: ["a@in.sigmere.com"], subject: "Contact", siteDomain: "a.ca", html: "<p>Email: <b>pat&#64;example.org</b></p>" });
  assert.equal(h.email_sha256, await sha256Hex("pat@example.org"));
  const c = await parseInboxEmail({
    from: "forwarding-noreply@google.com", to: ["a@in.sigmere.com"], subject: "(#123) Gmail Forwarding Confirmation - Receive Mail from owner@gmail.com", siteDomain: "a.ca",
    text: "Confirmation code: 812345678\nhttps://mail-settings.google.com/mail/vf-abc123",
  });
  assert.equal(c.kind, "forwarding_confirmation");
  assert.deepEqual(c.confirm, { code: "812345678", link: "https://mail-settings.google.com/mail/vf-abc123" });
  const fake = await parseInboxEmail({ from: "x@evil.com", to: ["a@in.sigmere.com"], subject: "Forwarding Confirmation", siteDomain: "a.ca", text: "https://evil-outlook.attacker.com/x https://mail-settings.google.com.evil.com/y" });
  assert.equal(fake.confirm?.link, null, "lookalike hosts are never shown as a link");
  assert.equal((await parseInboxEmail({ from: "news@shop.com", to: ["a@in.sigmere.com"], subject: "Weekly deals", siteDomain: "a.ca", text: "Hi" })).kind, "ignored");
});

test("CRM: only website-sourced contacts are ground truth", () => {
  assert.deepEqual(crmWebsiteLead({ id: "1", attributionSource: { url: "https://www.acme.ca/contact", medium: "form" } }, "acme.ca"), { web: true, kind: "form" });
  assert.deepEqual(crmWebsiteLead({ id: "2", attributionSource: { medium: "calendar" } }, "acme.ca"), { web: true, kind: "booking" });
  assert.equal(crmWebsiteLead({ id: "3", source: "Facebook Lead Ad" }, "acme.ca").web, false);
  assert.equal(crmWebsiteLead({ id: "4", source: "manual" }, "acme.ca").web, false);
  assert.equal(crmWebsiteLead({ id: "5" }, "acme.ca").web, false, "unknown origin isn't counted");
});

test("week starts Monday", () => {
  assert.equal(weekStart("2026-12-06"), "2026-11-30");
  assert.equal(weekStart("2026-11-30"), "2026-11-30");
});

test("webhook signatures: valid, tampered, stale", async () => {
  const { verifySvix } = await import("./accuracy.ts");
  const secret = "whsec_" + btoa("0123456789abcdef0123456789abcdef");
  const body = '{"type":"email.received","data":{"email_id":"e1"}}';
  const ts = String(Math.floor(now.getTime() / 1000));
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode("0123456789abcdef0123456789abcdef"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`msg_1.${ts}.${body}`)))));
  const h = (s: string, t = ts) => new Headers({ "svix-id": "msg_1", "svix-timestamp": t, "svix-signature": `v1,bad v1,${s}` });
  assert.equal(await verifySvix(secret, h(sig), body, now.getTime()), true);
  assert.equal(await verifySvix(secret, h(sig), body + " ", now.getTime()), false);
  assert.equal(await verifySvix(secret, h(sig, String(Number(ts) - 600)), body, now.getTime()), false);
});

test("a test lead sent through the real form, arriving by inbox, is a test pass, not a lead or a miss", () => {
  const leads = [L({ id: "t", visitor_id: "vt", is_test: true }), L({ id: "r", visitor_id: "vr" })];
  const truth = [T({ id: "x", source: "inbox", sg_vid: "vt" }), T({ id: "y", source: "inbox", sg_vid: "vr", ts: "2026-12-03T14:01:00Z" })];
  const m = reconcile(truth, leads);
  assert.deepEqual(m.map((x) => [x.truth_id, x.lead_id, !!x.test]).sort(), [["x", "t", true], ["y", "r", false]]);
  const s = sc({ truth, matches: m, leads });
  assert.deepEqual([s.truth, s.captured, s.leads], [1, 1, 1], "the test counts nowhere in the scorecard");
  // without a visitor id, a test lead never soaks up a real email by time alone
  assert.equal(reconcile([T({ source: "inbox" })], [L({ is_test: true, visitor_id: null })])[0]!.test, undefined);
});
