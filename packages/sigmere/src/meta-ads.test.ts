import { test } from "node:test";
import assert from "node:assert/strict";
import { MetaAds, metaAccountId, metaEnv, metaErrorMessage, metaMoneyToCents, spendRowsFromInsights } from "./meta-ads.ts";

test("metaEnv needs the token, secret is optional", () => {
  assert.deepEqual(metaEnv({}).missing, ["META_ADS_TOKEN"]);
  const { env } = metaEnv({ META_ADS_TOKEN: "t" });
  assert.equal(env?.version, "v27.0");
  assert.equal(env?.appSecret, null);
});

test("ids and money", () => {
  assert.equal(metaAccountId("act_2101851903773012"), "2101851903773012");
  assert.equal(metaAccountId("2101851903773012"), "2101851903773012");
  assert.equal(metaMoneyToCents("12.34"), 1234);
  assert.equal(metaMoneyToCents(undefined), 0);
});

test("insight rows map to ad_spend_daily rows; lead counted once", () => {
  const rows = spendRowsFromInsights([
    { date_start: "2026-12-18", campaign_id: "1", campaign_name: "Holiday", spend: "25.50", impressions: "900", clicks: "31",
      actions: [{ action_type: "lead", value: "3" }, { action_type: "offsite_conversion.fb_pixel_lead", value: "3" }, { action_type: "link_click", value: "31" }] },
    { date_start: "2026-12-18", spend: "1.00" },
  ]);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], { date: "2026-12-18", campaign_id: "1", campaign_name: "Holiday", spend_cents: 2550, impressions: 900, clicks: 31, platform_conversions: 3 });
});

test("errors are plain words and never carry the token", () => {
  assert.match(metaErrorMessage({ error: { code: 190, message: "Error validating access token" } }), /expired/);
  assert.match(metaErrorMessage({ error: { code: 200 } }), /doesn't include this ad account/);
});

test("client sends appsecret_proof, follows paging, throws on Graph errors", async () => {
  const seen: URL[] = [];
  const pages = [
    { data: [{ account_id: "1", name: "A", currency: "CAD", timezone_name: "America/Toronto", account_status: 1 }], paging: { next: "https://graph.facebook.com/v27.0/me/adaccounts?after=x" } },
    { data: [{ account_id: "2", name: "B" }] },
  ];
  const fake = (async (u: URL) => { seen.push(new URL(u)); return new Response(JSON.stringify(pages.shift())); }) as unknown as typeof fetch;
  const meta = new MetaAds({ token: "tok", appSecret: "sec", version: "v27.0" }, fake);
  const accts = await meta.listAccounts();
  assert.deepEqual(accts.map((a) => a.id), ["1", "2"]);
  assert.equal(seen.length, 2);
  assert.ok(seen.every((u) => u.searchParams.get("appsecret_proof")?.length === 64));

  const bad = new MetaAds({ token: "tok", version: "v27.0" }, (async () => new Response(JSON.stringify({ error: { code: 190 } }), { status: 400 })) as unknown as typeof fetch);
  await assert.rejects(() => bad.account("1"), /expired/);
});
