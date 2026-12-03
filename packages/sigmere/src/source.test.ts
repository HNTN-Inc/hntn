import { test } from "node:test";
import assert from "node:assert/strict";
import { classifySource, hasAttribution, type SourceInput } from "./source.ts";

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const IG = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 312.0";
const FB = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 [FBAN/FBIOS;FBAV/450.0]";
const TT = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36 musical_ly_2023";
const LI = "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 LinkedInApp";

const base: SourceInput = { params: {}, referrer: "", ua: CHROME, siteDomain: "physio.ca" };
const run = (over: Partial<SourceInput>) => classifySource({ ...base, ...over });

const cases: [string, Partial<SourceInput>, string, string, string?][] = [
  // [name, input, channel, confidence, detected_by]
  ["gclid", { params: { gclid: "Cj0KCQ" } }, "google_ads", "confirmed", "gclid"],
  ["gbraid (iOS)", { params: { gbraid: "0AAAA" } }, "google_ads", "confirmed", "gbraid"],
  ["wbraid", { params: { wbraid: "1BBBB" } }, "google_ads", "confirmed", "wbraid"],
  ["gclid beats a google referrer", { params: { gclid: "x" }, referrer: "https://www.google.com/" }, "google_ads", "confirmed", "gclid"],
  ["gclid beats utm saying facebook", { params: { gclid: "x", utm_source: "facebook" } }, "google_ads", "confirmed", "gclid"],
  ["sg=meta + fbclid = meta paid", { params: { sg: "meta.12345", fbclid: "IwAR" } }, "meta_paid", "confirmed", "sg"],
  ["sg=gbp = google maps", { params: { sg: "gbp" } }, "google_maps", "confirmed", "sg"],
  ["unknown sg value falls through", { params: { sg: "zzz" } }, "direct", "unknown", "none"],
  ["msclkid", { params: { msclkid: "abc" } }, "bing_ads", "confirmed", "msclkid"],
  ["ttclid", { params: { ttclid: "abc" } }, "tiktok", "confirmed", "ttclid"],
  ["li_fat_id", { params: { li_fat_id: "abc" } }, "linkedin", "confirmed", "li_fat_id"],
  ["fbclid alone = meta organic (probable)", { params: { fbclid: "IwAR" } }, "meta_organic", "probable", "fbclid"],
  ["fbclid + paid utm = meta paid (probable)", { params: { fbclid: "IwAR", utm_source: "facebook", utm_medium: "paid" } }, "meta_paid", "probable", "fbclid+utm"],
  ["utm google cpc, gclid stripped", { params: { utm_source: "google", utm_medium: "cpc" } }, "google_ads", "probable", "utm"],
  ["utm gbp", { params: { utm_source: "gbp", utm_medium: "organic" } }, "google_maps", "probable", "utm"],
  ["utm email", { params: { utm_source: "mailchimp", utm_medium: "email" } }, "email", "probable", "utm"],
  ["utm unknown source", { params: { utm_source: "flyer" } }, "other", "probable", "utm"],
  ["google.ca referrer", { referrer: "https://www.google.ca/" }, "google_organic", "probable", "referrer"],
  ["google.co.uk referrer", { referrer: "https://www.google.co.uk/" }, "google_organic", "probable", "referrer"],
  ["google maps referrer", { referrer: "https://www.google.com/maps/place/x" }, "google_maps", "probable", "referrer"],
  ["maps.google referrer", { referrer: "https://maps.google.com/" }, "google_maps", "probable", "referrer"],
  ["bing referrer", { referrer: "https://www.bing.com/search?q=x" }, "bing_organic", "probable", "referrer"],
  ["chatgpt referrer", { referrer: "https://chatgpt.com/" }, "ai_assistant", "confirmed", "referrer"],
  ["perplexity referrer", { referrer: "https://www.perplexity.ai/search" }, "ai_assistant", "confirmed", "referrer"],
  ["gemini is AI, not google organic", { referrer: "https://gemini.google.com/app" }, "ai_assistant", "confirmed", "referrer"],
  ["copilot referrer", { referrer: "https://copilot.microsoft.com/" }, "ai_assistant", "confirmed", "referrer"],
  ["facebook referrer", { referrer: "https://l.facebook.com/" }, "meta_organic", "probable", "referrer"],
  ["instagram in-app, no referrer", { ua: IG }, "meta_organic", "probable", "in_app_ua"],
  ["facebook in-app, no referrer", { ua: FB }, "meta_organic", "probable", "in_app_ua"],
  ["tiktok in-app", { ua: TT }, "tiktok", "probable", "in_app_ua"],
  ["linkedin in-app", { ua: LI }, "linkedin", "probable", "in_app_ua"],
  ["other site = referral", { referrer: "https://yelp.ca/biz/physio" }, "referral", "confirmed", "referrer"],
  ["own domain is not a referral", { referrer: "https://physio.ca/about" }, "direct", "unknown", "none"],
  ["own subdomain is not a referral", { referrer: "https://book.physio.ca/" }, "direct", "unknown", "none"],
  ["booking domain listed as own", { referrer: "https://physio.janeapp.com/", ownDomains: ["physio.janeapp.com"] }, "direct", "unknown", "none"],
  ["nothing = direct", {}, "direct", "unknown", "none"],
  ["garbage referrer = direct", { referrer: "not a url" }, "direct", "unknown", "none"],
];

for (const [name, input, channel, confidence, by] of cases) {
  test(`source: ${name}`, () => {
    const r = run(input);
    assert.equal(r.channel, channel);
    assert.equal(r.confidence, confidence);
    if (by) assert.equal(r.detected_by, by);
  });
}

test("click id and utm are kept on the source", () => {
  const r = run({ params: { gclid: "abc", utm_campaign: "spring", utm_id: "987" } });
  assert.equal(r.click_id_type, "gclid");
  assert.equal(r.click_id, "abc");
  assert.equal(r.utm.utm_campaign, "spring");
  assert.equal(r.campaign_id, "987");
});

test("sg campaign id is captured", () => {
  assert.equal(run({ params: { sg: "meta.555" } }).campaign_id, "555");
});

test("hasAttribution", () => {
  assert.equal(hasAttribution({ gclid: "x" }), true);
  assert.equal(hasAttribution({ utm_source: "x" }), true);
  assert.equal(hasAttribution({ page: "2" }), false);
});
