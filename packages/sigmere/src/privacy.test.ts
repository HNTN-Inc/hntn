import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyField, sanitiseFields, fsaFromPostal } from "./fields.ts";
import { normaliseEmail, normalisePhone, sha256Hex, identityHashes } from "./hash.ts";
import { spamReason } from "./spam.ts";
import { botReason, parseUa } from "./ua.ts";

test("safe fields: allowed ones", () => {
  assert.equal(classifyField("email", "email"), "email");
  assert.equal(classifyField("your-phone tel", "tel"), "phone");
  assert.equal(classifyField("postal_code"), "postal_code");
  assert.equal(classifyField("first_name"), "first_name");
  assert.equal(classifyField("full name"), "name");
  assert.equal(classifyField("message how can we help"), "message");
  assert.equal(classifyField("service_requested"), "service");
  assert.equal(classifyField("courriel"), "email");
});

test("safe fields: never passwords, cards or health", () => {
  for (const [d, t] of [["password", "password"], ["pass", "text"], ["cc-number", "text"], ["card_number", "text"], ["cvv", "text"],
    ["health_condition", "text"], ["medical history message", "textarea"], ["date of birth dob", "text"], ["insurance policy", "text"],
    ["ohip number", "text"], ["sin", "text"], ["username", "text"], ["anything", "hidden"]] as const) {
    assert.equal(classifyField(d, t), null, `${d} must not be captured`);
  }
});

test("server re-check drops unknown fields and card numbers", () => {
  assert.deepEqual(sanitiseFields({ email: " a@b.ca ", password: "x", ssn: "1" }), { email: "a@b.ca" });
  assert.deepEqual(sanitiseFields({ message: "card 4111 1111 1111 1111 thanks" }), {});
  assert.deepEqual(sanitiseFields({ phone: "905 555 1234" }), { phone: "905 555 1234" });
  assert.deepEqual(sanitiseFields(null), {});
});

test("FSA from postal code", () => {
  assert.equal(fsaFromPostal("l6j 1a1"), "L6J");
  assert.equal(fsaFromPostal("L6J"), "L6J");
  assert.equal(fsaFromPostal("90210"), null);
  assert.equal(fsaFromPostal("D1A 1A1"), null); // D isn't a valid first letter
});

test("normalisation for ad platforms", async () => {
  assert.equal(normaliseEmail("  John.Smith+promo@Gmail.com "), "johnsmith@gmail.com");
  assert.equal(normaliseEmail("Jane.Doe@Example.ca"), "jane.doe@example.ca");
  assert.equal(normaliseEmail("nope"), null);
  assert.equal(normalisePhone("(905) 555-1234"), "+19055551234");
  assert.equal(normalisePhone("1-905-555-1234"), "+19055551234");
  assert.equal(normalisePhone("+44 20 7946 0958"), "+442079460958");
  assert.equal(normalisePhone("555-1234"), null);
  assert.equal(await sha256Hex("test@example.com"), "973dfe463ec85785f5f95af5ba3906eedb2d931c24e69824a89ea65dba4e813b");
  const h = await identityHashes({ email: "TEST@example.com", phone: "nope" });
  assert.equal(h.email_sha256, "973dfe463ec85785f5f95af5ba3906eedb2d931c24e69824a89ea65dba4e813b");
  assert.equal(h.phone_sha256, null);
});

test("spam detection", () => {
  assert.equal(spamReason({ fields: { name: "Sarah Lee", email: "sarah@gmail.com", message: "Do you take walk-ins?" }, fillMs: 40000 }), null);
  assert.equal(spamReason({ fields: { name: "Sarah" }, honeypotFilled: true }), "honeypot");
  assert.equal(spamReason({ fields: { name: "Sarah" }, fillMs: 800 }), "too_fast");
  assert.equal(spamReason({ fields: { email: "x@mailinator.com" } }), "disposable_email");
  assert.equal(spamReason({ fields: { name: "xkcdvbnmqw" } }), "gibberish_name");
  assert.equal(spamReason({ fields: { name: "HjKwPqLzRtAb" } }), "gibberish_name");
  assert.equal(spamReason({ fields: { name: "www.cheap-seo.biz" } }), "gibberish_name");
  assert.equal(spamReason({ fields: { message: "We offer SEO services to rank on Google first page" } }), "spam_pattern");
  assert.equal(spamReason({ fields: { message: "a http://a.co b http://b.co c http://c.co" } }), "many_links");
  // Real names that look unusual must pass
  for (const name of ["Nguyen Thi", "Siobhan O'Brien", "Xu Li", "Ng", "Szczepański", "Олена Шевченко"]) {
    assert.equal(spamReason({ fields: { name }, fillMs: 30000 }), null, name);
  }
});

test("bot filter", () => {
  const now = Date.now();
  const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
  assert.equal(botReason(chrome, { now }), null);
  assert.equal(botReason("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", { now }), "ua");
  assert.equal(botReason("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/120.0 Safari/537.36", { now }), "ua");
  assert.equal(botReason(chrome + " Chrome-Lighthouse", { now }), "ua");
  assert.equal(botReason(chrome, { now, webdriver: true }), "webdriver");
  assert.equal(botReason(chrome, { now, eventTs: [now + 3_600_000] }), "future_ts");
  assert.equal(botReason("x", { now }), "no_ua");
});

test("device parsing", () => {
  assert.deepEqual(parseUa("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1"), { device: "phone", browser: "safari", in_app: null });
  assert.equal(parseUa("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1").device, "tablet");
  assert.equal(parseUa("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0").browser, "edge");
});
