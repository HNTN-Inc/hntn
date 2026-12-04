import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareBatch, originAllowed, type IngestContext } from "./ingest.ts";

const now = Date.parse("2026-12-03T20:00:00Z");
const CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const site = { id: "11111111-1111-1111-1111-111111111111", domain: "physio.ca", allowed_origins: [], cross_domains: ["physio.janeapp.com"], excluded_paths: ["/admin"], test_mode: false };
const ctx: IngestContext = { site, ua: CHROME, origin: "https://www.physio.ca", geo: { country: "CA", region: "ON", city: "Oakville", postal: "L6J" }, now };
const ids = { k: "a".repeat(32), v: "vis_12345678", s: "ses_12345678" };

test("origin must be the site's domain", () => {
  assert.equal(originAllowed(site, "https://physio.ca"), true);
  assert.equal(originAllowed(site, "https://www.physio.ca"), true);
  assert.equal(originAllowed(site, "https://physio.janeapp.com"), true);
  assert.equal(originAllowed(site, "https://evilphysio.ca"), false);
  assert.equal(originAllowed(site, "https://physio.ca.evil.com"), false);
  assert.equal(originAllowed(site, "http://localhost:3000"), false);
  assert.equal(originAllowed({ ...site, test_mode: true }, "http://localhost:3000"), true);
  assert.equal(originAllowed(site, null), false);
});

test("a pageview from Google Ads becomes a confirmed google_ads source with geo", async () => {
  const r = await prepareBatch(
    { ...ids, n: 1, c: "g", lt: now - 2000, a: { q: { gclid: "Cj0" }, r: "https://www.google.com/" }, e: [{ t: "pageview", ts: now - 1000, u: "https://physio.ca/back-pain?gclid=Cj0", r: "https://www.google.com/" }] },
    ctx,
  );
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.batch.source?.channel, "google_ads");
  assert.equal(r.batch.source?.confidence, "confirmed");
  assert.equal(r.batch.events[0]!.path, "/back-pain");
  assert.equal(r.batch.device, "phone");
  assert.equal(r.batch.fsa_approx, "L6J");
  assert.equal(r.batch.city, "Oakville");
});

test("a phone tap becomes a call lead; a form becomes a form lead with hashes", async () => {
  const r = await prepareBatch(
    {
      ...ids, c: "g",
      e: [
        { t: "tel_tap", ts: now - 5000, u: "https://physio.ca/", p: { h: "+19055551234" } },
        { t: "form_submit", ts: now - 1000, u: "https://physio.ca/contact", p: { f: "contact", ms: 45000, fn: ["name", "email"], fields: { name: "Sarah Lee", email: "Sarah@Gmail.com", postal_code: "L6J 1A1", password: "hunter2" } } },
      ],
    },
    ctx,
  );
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.batch.leads.map((l) => l.kind), ["call", "form"]);
  const form = r.batch.leads[1]!;
  assert.equal(form.fields_safe.password, undefined);
  assert.equal(form.fsa, "L6J");
  assert.equal(form.is_spam, false);
  assert.match(form.email_sha256 ?? "", /^[a-f0-9]{64}$/);
  assert.equal(r.batch.events[1]!.props.fields, undefined, "values are kept on the lead only, never in event props");
  assert.equal(r.batch.source, null, "no new session, no source");
});

test("without consent: no form values, no hashes", async () => {
  const r = await prepareBatch(
    { ...ids, c: "d", e: [{ t: "form_submit", ts: now - 1000, u: "https://physio.ca/contact", p: { ms: 45000, fields: { email: "a@b.ca", name: "A B" } } }] },
    ctx,
  );
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.batch.leads[0]!.fields_safe, {});
  assert.equal(r.batch.leads[0]!.email_sha256, null);
  assert.equal(r.batch.consent_state, "denied");
});

test("spam form is kept but flagged", async () => {
  const r = await prepareBatch({ ...ids, c: "g", e: [{ t: "form_submit", ts: now - 1000, u: "https://physio.ca/contact", p: { ms: 600, fields: { name: "Bob" } } }] }, ctx);
  assert.ok(r.ok && r.batch.leads[0]!.is_spam && r.batch.leads[0]!.spam_reason === "too_fast");
});

test("drops: bots, wrong origin, bad ids, excluded paths, junk types, old events", async () => {
  const ev = [{ t: "pageview", ts: now - 1000, u: "https://physio.ca/" }];
  const bot = await prepareBatch({ ...ids, c: "g", e: ev }, { ...ctx, ua: "Mozilla/5.0 (compatible; bingbot/2.0)" });
  assert.deepEqual([bot.ok, !bot.ok && bot.reason], [false, "bot:ua"]);
  const wd = await prepareBatch({ ...ids, c: "g", wd: 1, e: ev }, ctx);
  assert.equal(!wd.ok && wd.reason, "bot:webdriver");
  const origin = await prepareBatch({ ...ids, c: "g", e: ev }, { ...ctx, origin: "https://other.ca" });
  assert.equal(!origin.ok && origin.status, 403);
  const badIds = await prepareBatch({ ...ids, v: "x", c: "g", e: ev }, ctx);
  assert.equal(!badIds.ok && badIds.reason, "bad_ids");
  const excluded = await prepareBatch({ ...ids, c: "g", e: [{ t: "pageview", ts: now - 1000, u: "https://physio.ca/admin/x" }] }, ctx);
  assert.equal(!excluded.ok && excluded.reason, "no_events");
  const junk = await prepareBatch({ ...ids, c: "g", e: [{ t: "drop_table", ts: now, u: "https://physio.ca/" }, { t: "pageview", ts: now - 3 * 86400_000, u: "https://physio.ca/" }] }, ctx);
  assert.equal(!junk.ok && junk.reason, "no_events");
  const notJson = await prepareBatch("hello", ctx);
  assert.equal(!notJson.ok && notJson.status, 400);
});

test("new session without attribution is direct", async () => {
  const r = await prepareBatch({ ...ids, n: 1, c: "g", a: { q: {}, r: "" }, e: [{ t: "pageview", ts: now - 1000, u: "https://physio.ca/" }] }, ctx);
  assert.ok(r.ok && r.batch.source?.channel === "direct");
});

test("unverified hostnames: real public hosts only", async () => {
  const { unverifiedHost } = await import("./ingest.ts");
  assert.deepEqual(unverifiedHost("https://www.Staging.Netlify.app"), { host: "staging.netlify.app", path: null });
  assert.deepEqual(unverifiedHost("https://copy.example.com/pricing?x=1"), { host: "copy.example.com", path: "/pricing" });
  for (const bad of [null, "null", "http://localhost:3000", "http://192.168.0.4", "file:///x.html", "chrome-extension://abc", "http://printer.local"]) {
    assert.equal(unverifiedHost(bad), null, String(bad));
  }
});
