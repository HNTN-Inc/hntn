import { test } from "node:test";
import assert from "node:assert/strict";
import { hasSigmereTag, runCheck, type CheckStats } from "./check.ts";

const KEY = "abc123abc123abc123abc123abc123ab";
const TAG = `<script async src="https://tag.sigmere.com/s/${KEY}.js"></script>`;
const NOW = new Date("2026-12-04T12:00:00Z");
const stats = (s: Partial<CheckStats> = {}): CheckStats => ({
  seenPaths: [], lastSeenAt: "2026-12-04T11:00:00Z", consentGap: 0.1, leads90: 10, leadsWithOutcome90: 6, phoneLcpP75: 1800, googleAdsConnected: false, ...s,
});
const page = (path: string, head: string, body: string) => ({ url: `https://example.ca${path}`, html: `<html><head>${head}</head><body>${body}</body></html>` });
const item = (r: ReturnType<typeof runCheck>, code: string) => r.items.find((i) => i.code === code)!;

test("a clean site scores 100 on what can be checked; Google Ads checks don't count yet", () => {
  const r = runCheck([page("/", TAG, `<a href="tel:9055550100">Call 905-555-0100</a><p>Welcome</p>`), page("/contact", TAG, `<a href="tel:9055550100">905-555-0100</a>`)], { siteKey: KEY, domain: "example.ca", crossDomains: [], stats: stats(), now: NOW });
  assert.equal(r.score, 100);
  assert.equal(item(r, "results_back").ok, null);
  assert.equal(item(r, "results_back").unlock, "Connect Google Ads");
});

test("tag missing on a page, unless the tag has seen that page (Tag Manager installs)", () => {
  const pages = [page("/", TAG, "hi"), page("/services", "", "hi")];
  const r1 = runCheck(pages, { siteKey: KEY, domain: "example.ca", crossDomains: [], stats: stats(), now: NOW });
  assert.equal(item(r1, "tag_all_pages").ok, false);
  assert.match(item(r1, "tag_all_pages").detail, /\/services/);
  const r2 = runCheck(pages, { siteKey: KEY, domain: "example.ca", crossDomains: [], stats: stats({ seenPaths: ["/services/"] }), now: NOW });
  assert.equal(item(r2, "tag_all_pages").ok, true);
  assert.ok(r1.score < r2.score);
});

test("silent tag, duplicate tags, plain-text phone numbers", () => {
  const gtag = `<script async src="https://www.googletagmanager.com/gtag/js?id=G-ABC123"></script>`;
  const r = runCheck([page("/", TAG + gtag + gtag, "Call us at (905) 555-0100")], { siteKey: KEY, domain: "example.ca", crossDomains: [], stats: stats({ lastSeenAt: "2026-12-02T00:00:00Z" }), now: NOW });
  assert.equal(item(r, "tag_live").ok, false);
  assert.equal(item(r, "duplicates").ok, false);
  assert.equal(item(r, "tel_links").ok, false);
  assert.equal(item(r, "consent").ok, false, "Google tags with no consent tool");
});

test("booking tool on another domain must be in the cross-domain list", () => {
  const p = [page("/", TAG, `<a href="https://acme.janeapp.com/book">Book</a>`)];
  assert.equal(item(runCheck(p, { siteKey: KEY, domain: "example.ca", crossDomains: [], stats: stats(), now: NOW }), "cross_domain").ok, false);
  assert.equal(item(runCheck(p, { siteKey: KEY, domain: "example.ca", crossDomains: ["janeapp.com"], stats: stats(), now: NOW }), "cross_domain").ok, true);
});

test("outcomes, consent gap and speed come from real data, or say what unlocks them", () => {
  const r = runCheck([page("/", TAG, "x")], { siteKey: KEY, domain: "example.ca", crossDomains: [], stats: stats({ leads90: 0, leadsWithOutcome90: 0, phoneLcpP75: null, consentGap: null }), now: NOW });
  assert.equal(item(r, "outcomes").ok, null);
  assert.equal(item(r, "speed").ok, null);
  assert.equal(r.items.find((i) => i.code === "consent_gap"), undefined);
  const slow = runCheck([page("/", TAG, "x")], { siteKey: KEY, domain: "example.ca", crossDomains: [], stats: stats({ phoneLcpP75: 4800, leadsWithOutcome90: 1 }), now: NOW });
  assert.equal(item(slow, "speed").severity, "high");
  assert.equal(item(slow, "outcomes").ok, false);
});

test("no pages: nothing is scored as passing", () => {
  const r = runCheck([], { siteKey: KEY, domain: "example.ca", crossDomains: [], stats: stats({ lastSeenAt: null }), now: NOW });
  assert.equal(item(r, "tag_all_pages").ok, null);
  assert.ok(r.score < 100);
  assert.equal(hasSigmereTag(TAG, KEY), true);
});

test("results back: off is a problem once connected; a low match rate is flagged", async () => {
  const { runCheck } = await import("./check.ts");
  const base = { lastSeenAt: null, consentGap: null, leads90: 0, leadsWithOutcome90: 0, phoneLcpP75: null, seenPaths: [] } as never;
  const r = runCheck([], { siteKey: "k", domain: "x.ca", crossDomains: [], stats: { ...(base as object), googleAdsConnected: true, loop: { uploadsEnabled: false, sent: 0, failed: 0, leads: 10, matchable: 3 } } as never });
  const rb = r.items.find((i) => i.code === "results_back")!;
  const mr = r.items.find((i) => i.code === "match_rate")!;
  assert.equal(rb.ok, false);
  assert.equal(mr.ok, false);
});
