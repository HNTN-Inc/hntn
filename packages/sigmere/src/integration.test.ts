import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bearerToken, brandFor, clampLimit, decodeCursor, deliveryVerdict, encodeCursor, hashToken, newToken, newWebhookSecret, nextAttempt,
  normaliseWhiteLabel, outcomeChanges, parseOutcome, parseScopes, pkceChallenge, randomString, redirectAllowed, RETRY_MINUTES,
  signWebhook, snippetHost, validRedirectUri, validWebhookUrl, webhookHeaders,
} from "./integration.ts";
import { verifySvix } from "./accuracy.ts";

test("tokens: right prefix, length, hash matches, never repeat", async () => {
  const a = await newToken("key"), b = await newToken("key"), c = await newToken("connect");
  assert.match(a.token, /^sgk_[A-Za-z0-9]{40}$/);
  assert.match(c.token, /^sgc_[A-Za-z0-9]{40}$/);
  assert.notEqual(a.token, b.token);
  assert.equal(a.prefix, a.token.slice(0, 12));
  assert.equal(a.hash, await hashToken(a.token));
  assert.equal(randomString(64).length, 64);
});

test("bearer: only our token shapes", async () => {
  const { token } = await newToken("key");
  assert.equal(bearerToken(`Bearer ${token}`), token);
  assert.equal(bearerToken(`bearer ${token}`), null);
  assert.equal(bearerToken("Bearer sgs_" + "a".repeat(40)), null, "an app secret is not an API token");
  assert.equal(bearerToken(null), null);
});

test("scopes: known ones only, deduped", () => {
  assert.deepEqual(parseScopes("read write:outcomes read"), ["read", "write:outcomes"]);
  assert.equal(parseScopes("read admin"), null);
  assert.equal(parseScopes(""), null);
  assert.equal(parseScopes("write:clients", ["read", "write:outcomes"]), null, "connect apps can't ask for write:clients");
});

test("redirects: https or localhost, exact match", () => {
  assert.ok(validRedirectUri("https://app.hintonad.com/sigmere/callback"));
  assert.ok(validRedirectUri("http://localhost:3000/cb"));
  assert.ok(!validRedirectUri("http://app.hintonad.com/cb"));
  assert.ok(!validRedirectUri("https://app.hintonad.com/cb#x"));
  assert.ok(!validRedirectUri("https://u:p@app.hintonad.com/cb"));
  assert.ok(redirectAllowed(["https://a.com/cb"], "https://a.com/cb"));
  assert.ok(!redirectAllowed(["https://a.com/cb"], "https://a.com/cb/../evil"));
  assert.ok(!redirectAllowed(["https://a.com/cb"], "https://a.com/cb?x=1"));
});

test("webhook urls: public https only", () => {
  assert.equal(validWebhookUrl("https://hooks.hintonad.com/sigmere").ok, true);
  for (const bad of ["http://hooks.example.com", "https://127.0.0.1/x", "https://[::1]/x", "https://localhost/x", "https://db.internal/x", "https://intranet/x", "https://a:b@example.com", "https://example.com:8443/x", "nope"]) {
    assert.equal(validWebhookUrl(bad).ok, false, bad);
  }
});

test("webhook signatures verify with the standard scheme (and fail when tampered)", async () => {
  const secret = newWebhookSecret();
  const body = JSON.stringify({ type: "lead.created", data: { id: "x" } });
  const h = await webhookHeaders(secret, "msg_1", body, 1_800_000_000_000);
  const asSvix = new Headers({ "svix-id": h["webhook-id"]!, "svix-timestamp": h["webhook-timestamp"]!, "svix-signature": h["webhook-signature"]! });
  assert.equal(await verifySvix(secret, asSvix, body, 1_800_000_000_000), true);
  assert.equal(await verifySvix(secret, asSvix, body + " ", 1_800_000_000_000), false);
  assert.equal(await verifySvix(newWebhookSecret(), asSvix, body, 1_800_000_000_000), false);
  assert.match(await signWebhook(secret, "a", 1, "b"), /^v1,[A-Za-z0-9+/]+=*$/);
});

test("retries back off, then give up; 2xx sent, 410 gone", () => {
  const now = new Date("2026-12-07T00:00:00Z");
  assert.equal(nextAttempt(1, now)?.toISOString(), "2026-12-07T00:01:00.000Z");
  assert.equal(nextAttempt(2, now)?.toISOString(), "2026-12-07T00:05:00.000Z");
  assert.equal(nextAttempt(RETRY_MINUTES.length + 1, now), null);
  assert.equal(deliveryVerdict(204), "sent");
  assert.equal(deliveryVerdict(410), "gone");
  assert.equal(deliveryVerdict(500), "retry");
  assert.equal(deliveryVerdict(null), "retry");
});

test("cursor round-trips and rejects junk", () => {
  const c = encodeCursor("2026-12-04T02:41:48.769Z", "0449f4de-168f-4468-ad53-da1ec0aeff4d");
  assert.deepEqual(decodeCursor(c), { ts: "2026-12-04T02:41:48.769Z", id: "0449f4de-168f-4468-ad53-da1ec0aeff4d" });
  assert.equal(decodeCursor("not-a-cursor"), null);
  assert.equal(decodeCursor(btoa("2026-01-01|'; drop table")), null);
  assert.equal(clampLimit("500"), 200);
  assert.equal(clampLimit("x"), 50);
});

test("pkce S256 matches the RFC 7636 example", async () => {
  assert.equal(await pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
});

test("outcomes: validation and never backwards", () => {
  const site = "93ca2475-134c-4218-be06-35f937c17882";
  assert.equal(parseOutcome({ site_id: site, sg_vid: "3y3t5d2l624i2l3k154s", stage: "won", value_cents: 45000 }).ok, true);
  assert.equal(parseOutcome({ site_id: site, stage: "won" }).ok, false, "needs a lead");
  assert.equal(parseOutcome({ site_id: site, sg_vid: "3y3t5d2l624i2l3k154s", stage: "paid" }).ok, false);
  assert.equal(parseOutcome({ site_id: site, sg_vid: "3y3t5d2l624i2l3k154s", stage: "booked", value_cents: 100 }).ok, false, "value only with won");
  assert.equal(parseOutcome({ site_id: site, sg_vid: "3y3t5d2l624i2l3k154s", stage: "won", value_cents: 12.5 }).ok, false);
  assert.equal(parseOutcome({ site_id: site, sg_vid: "3y3t5d2l624i2l3k154s", stage: "booked", at: "2999-01-01" }).ok, false);
  assert.equal(outcomeChanges({ status: "won", value_cents: 100 }, { stage: "booked", value_cents: null }), false);
  assert.equal(outcomeChanges({ status: "won", value_cents: 100 }, { stage: "won", value_cents: 100 }), false);
  assert.equal(outcomeChanges({ status: "won", value_cents: 100 }, { stage: "won", value_cents: 200 }), true);
  assert.equal(outcomeChanges({ status: "won", value_cents: 100 }, { stage: "lost", value_cents: null }), true);
  assert.equal(outcomeChanges({ status: "new", value_cents: null }, { stage: "booked", value_cents: null }), true);
});

test("white-label: validated, off by default, tag domain unused until verified", () => {
  const r = normaliseWhiteLabel({ name: "Hinton Ad", product_names: { tag: "Hinton Tag", ai: "Hinton AI" }, tag_domain: "tag.hintonad.com", colors: { accent: "#0A6CFF" } });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.value.enabled, false);
  assert.equal(r.value.product_names.app, "Hinton Ad");
  assert.equal(normaliseWhiteLabel({ name: "" }).ok, false);
  assert.equal(normaliseWhiteLabel({ name: "X", logo_url: "http://x.com/l.png" }).ok, false);
  assert.equal(normaliseWhiteLabel({ name: "X", colors: { accent: "red" } }).ok, false);
  assert.equal(normaliseWhiteLabel({ name: "X", tag_domain: "hintonad.com" }).ok, false, "needs a sub-domain");
  assert.equal(brandFor({ ...r.value, tag_domain_verified: false }).name, "Sigmere", "off = Sigmere");
  const on = brandFor({ ...r.value, enabled: true, tag_domain_verified: false });
  assert.equal(on.product_names.tag, "Hinton Tag");
  assert.equal(snippetHost(on, "https://tag.sigmere.com"), "https://tag.sigmere.com", "unverified domain not used");
  assert.equal(snippetHost({ ...on, tag_domain_verified: true }, "https://tag.sigmere.com"), "https://tag.hintonad.com");
});
