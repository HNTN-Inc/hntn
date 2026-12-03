/**
 * Local end-to-end test of the tag: real Chromium + the built bundle + the engine (prepareBatch)
 * + the sigmere.ingest SQL function on a local Postgres. No Supabase or Vercel needed.
 *   PGHOST=/var/tmp/pgtest PGPORT=5499 PGUSER=postgres node --experimental-strip-types e2e/run.ts
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { prepareBatch } from "../../../packages/sigmere/src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const DB = `sigmere_e2e_${process.pid}`;
const psql = (sql: string, vars: Record<string, string> = {}, db = DB) =>
  execFileSync("psql", ["-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-d", db, ...Object.entries(vars).flatMap(([k, v]) => ["-v", `${k}=${v}`])], { input: sql, encoding: "utf8" }).trim();

// ---- database
psql(`create database ${DB}`, {}, "postgres");
const cleanup = () => psql(`drop database if exists ${DB} with (force)`, {}, "postgres");
process.on("exit", cleanup);
psql(readFileSync(join(root, "supabase/tests/supabase-stubs.sql"), "utf8"));
for (const f of execFileSync("ls", [join(root, "supabase/migrations")], { encoding: "utf8" }).trim().split("\n")) psql(readFileSync(join(root, "supabase/migrations", f), "utf8"));
const ws = psql(`insert into sigmere.workspaces (name, kind) values ('Delta Physio', 'business') returning id`);
const [siteId, key] = psql(`insert into sigmere.sites (workspace_id, domain, test_mode) values ('${ws}', 'delta-physio.ca', true) returning id || '|' || site_key`).split("|") as [string, string];
const site = { id: siteId, domain: "delta-physio.ca", allowed_origins: [], cross_domains: [], excluded_paths: [], test_mode: true };

// ---- tag server (stands in for tag.sigmere.com)
const TAG = (readFileSync(join(here, "..", "src/generated/tag.ts"), "utf8").match(/export const TAG_JS = (".*");/) ?? [])[1];
assert.ok(TAG, "run `pnpm tag` first");
const tagJs = (JSON.parse(TAG) as string).replace("__SG_KEY__", key);
const payloads: string[] = [];
const results: string[] = [];
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type" };
const body = (req: IncomingMessage) => new Promise<string>((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => r(b)); });
const tagServer = createServer(async (req: IncomingMessage, res: ServerResponse) => {
  if (req.url === `/s/${key}.js`) return res.writeHead(200, { "Content-Type": "application/javascript", ...cors }).end(tagJs);
  if (req.url === `/f/${key}.json`) return res.writeHead(200, { "Content-Type": "application/json", ...cors }).end(JSON.stringify({ v: 1, q: 0, x: [], fixes: [] }));
  if (req.url === "/c" && req.method === "POST") {
    const text = await body(req);
    payloads.push(text);
    const r = await prepareBatch(JSON.parse(text), { site, ua: String(req.headers["user-agent"]), origin: String(req.headers.origin ?? ""), geo: { country: "CA", region: "ON", city: "Oakville", postal: "L6J" }, now: Date.now() });
    if (r.ok) results.push(psql(`select sigmere.ingest(:'p'::jsonb)`, { p: JSON.stringify(r.batch) }));
    else results.push(`dropped:${r.reason}`);
    return res.writeHead(204, cors).end();
  }
  res.writeHead(404, cors).end();
});
const pageServer = (consent: string) =>
  createServer((req, res) => {
    const html = readFileSync(join(here, "page.html"), "utf8").replace("/*TAG*/", `http://127.0.0.1:4200/s/${key}.js`).replace("/*CONSENT*/", consent);
    res.writeHead(200, { "Content-Type": "text/html" }).end(html);
  });
await new Promise<void>((r) => tagServer.listen(4200, r));
const grantedPages = pageServer("");
const deniedPages = pageServer("window.sigmere.push(['consent','denied']);");
await new Promise<void>((r) => grantedPages.listen(4100, r));
await new Promise<void>((r) => deniedPages.listen(4101, r));

const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
// The UA is set at launch: Chromium sends unload beacons with the launch UA, not the context override.
const humanBrowser = await chromium.launch({ args: [`--user-agent=${UA}`] });
const botBrowser = await chromium.launch();
const human = { userAgent: UA, viewport: { width: 390, height: 844 } };
const notWebdriver = () => Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false });
const t0 = Date.now();

async function visit(port: number, opts: { human: boolean; form: boolean }) {
  const ctx = await (opts.human ? humanBrowser : botBrowser).newContext(opts.human ? human : {});
  if (opts.human) await ctx.addInitScript(notWebdriver);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e: Error) => errors.push(e.message));
  page.on("console", (m: { type(): string; text(): string }) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`http://localhost:${port}/?gclid=E2E-GCLID-123&utm_source=google&utm_medium=cpc&utm_campaign=physio`);
  await page.waitForFunction(() => !!(window as unknown as { __sgLoaded?: boolean }).__sgLoaded);
  await page.mouse.wheel(0, 2500);
  await page.click("#call");
  await page.click("#book");
  if (opts.form) {
    await page.fill("#fn", "Ann");
    await page.fill("#em", "Ann.Smith+physio@Gmail.com");
    await page.fill("#ph", "(905) 555-0199");
    await page.fill("#pc", "L6J 1A1");
    await page.fill("#pw", "hunter2-SECRET");
    await page.fill("#cc", "4111 1111 1111 1111");
    await page.fill("#hc", "back pain SECRET-HEALTH");
    await page.fill("#msg", "Need an appointment next week");
    await page.waitForTimeout(2600); // a human takes more than 2.5 s to fill a form
    await page.click("button[type=submit]");
    await page.waitForSelector("#ok");
  }
  await page.click("#spa");
  await page.waitForTimeout(300);
  const cookies = (await ctx.cookies()).map((c: { name: string }) => c.name);
  const hidden = await page.$$eval("#quote input[type=hidden]", (els: HTMLInputElement[]) => els.map((e) => e.name));
  await page.goto("about:blank"); // pagehide → final beacon
  await page.waitForTimeout(500);
  await ctx.close();
  return { errors, cookies, hidden };
}

try {
  // 1. Consent granted (no consent tool) — the normal Ontario case
  const a = await visit(4100, { human: true, form: true });
  // 2. Consent denied via window.sigmere
  const b = await visit(4101, { human: true, form: true });
  // 3. Unmodified headless Chromium must be dropped as a bot
  await visit(4100, { human: false, form: false });
  await new Promise((r) => setTimeout(r, 1500));
  const elapsed = (Date.now() - t0) / 1000;

  assert.deepEqual(a.errors, [], "no console errors (granted)");
  assert.deepEqual(b.errors, [], "no console errors (denied)");
  assert.ok(a.cookies.includes("sg_vid") && a.cookies.includes("sg_sid"), "first-party cookies set with consent");
  assert.ok(!b.cookies.some((c: string) => c.startsWith("sg_")), "no cookies when consent is denied");
  assert.ok(a.hidden.includes("sg_vid") && a.hidden.includes("gclid"), "hidden fields added with consent");
  assert.ok(!b.hidden.some((n: string) => n.startsWith("sg_") || n === "gclid"), "no hidden fields when consent is denied");

  const all = payloads.join("\n");
  for (const secret of ["hunter2-SECRET", "4111 1111", "SECRET-HEALTH"]) assert.ok(!all.includes(secret), `never sent: ${secret}`);
  assert.ok(results.some((r) => r === "dropped:bot:ua" || r === "dropped:bot:webdriver"), "headless bot dropped: " + results.join(","));

  const q = (sql: string) => psql(sql);
  const vids = q(`select string_agg(distinct visitor_id, ',') from sigmere.events where site_id = '${siteId}'`).split(",");
  assert.equal(vids.length, 2, "two visitors (granted + denied), bot excluded");
  const grantedVid = q(`select visitor_id from sigmere.leads where site_id = '${siteId}' and kind = 'form' and fields_safe <> '{}'::jsonb`);
  const types = q(`select string_agg(type::text || ':' || n, ',' order by type) from (select type, count(*) n from sigmere.events where visitor_id = '${grantedVid}' group by type) x`);
  console.log("granted visitor events:", types);
  for (const t of ["pageview:2", "scroll:", "tel_tap:1", "booking_click:1", "form_start:1", "form_submit:1"]) assert.ok(types.includes(t), `event ${t}`);
  const src = q(`select s.channel || '|' || s.confidence || '|' || s.click_id from sigmere.sessions x join sigmere.sources s on s.id = x.source_id where x.visitor_id = '${grantedVid}'`);
  assert.equal(src, "google_ads|confirmed|E2E-GCLID-123", "source");
  const lead = JSON.parse(q(`select row_to_json(l) from (select kind, fields_safe, fsa, is_spam, spam_reason, is_test, email_sha256 is not null as has_email_hash, phone_sha256 is not null as has_phone_hash, first_touch_id is not null as has_touch from sigmere.leads where visitor_id = '${grantedVid}' and kind = 'form') l`));
  console.log("form lead:", lead);
  assert.deepEqual(Object.keys(lead.fields_safe).sort(), ["email", "first_name", "message", "phone", "postal_code"]);
  assert.equal(lead.fsa, "L6J");
  assert.equal(lead.is_spam, false, "real lead is not spam: " + lead.spam_reason);
  assert.ok(lead.has_email_hash && lead.has_phone_hash && lead.has_touch && lead.is_test);
  assert.equal(q(`select count(*) from sigmere.leads where visitor_id = '${grantedVid}' and kind = 'call'`), "1", "phone tap lead");
  const denied = JSON.parse(q(`select json_agg(json_build_object('f', fields_safe, 'e', email_sha256, 'c', consent_state)) from sigmere.leads l join (select distinct visitor_id, consent_state from sigmere.events) e using (visitor_id) where l.visitor_id <> '${grantedVid}'`));
  assert.ok(denied.length >= 1 && denied.every((d: { f: object; e: string | null; c: string }) => Object.keys(d.f).length === 0 && d.e === null && d.c === "denied"), "denied: leads counted, no values, no hashes");
  assert.equal(q(`select status from sigmere.sites where id = '${siteId}'`), "live");
  assert.ok(elapsed < 60, `visible within 60 s (took ${elapsed.toFixed(1)} s)`);
  console.log(`E2E passed in ${elapsed.toFixed(1)} s · ${payloads.length} beacons`);
} finally {
  await humanBrowser.close();
  await botBrowser.close();
  tagServer.close();
  grantedPages.close();
  deniedPages.close();
}
