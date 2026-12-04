#!/usr/bin/env node
/**
 * Loads Statistics Canada FSA (postal area) shapes into sigmere.fsa_boundaries, for the Area map.
 *
 * 1. Download the free "Forward Sortation Areas, Boundary file" (2021 Census, cartographic, shapefile)
 *    from statcan.gc.ca (their site blocks automated downloads, so do it in a browser).
 * 2. Convert it to WGS84 GeoJSON and simplify it (mapshaper is free and runs locally):
 *      npx mapshaper lfsa000b21a_e.shp -proj wgs84 -simplify 8% keep-shapes -o format=geojson precision=0.0001 fsa.json
 * 3. Load it (server-side only; the service key never goes in the browser, a commit or a doc):
 *      SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/load-fsa-boundaries.mjs fsa.json [--as-of 2021-05-11] [--dry-run]
 *
 * Upserts by FSA code; keeps households / income if they were loaded separately. Re-running is safe.
 */
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const ai = args.indexOf("--as-of");
const file = args.find((a, i) => !a.startsWith("--") && i !== ai + 1);
const dry = args.includes("--dry-run");
const asOf = ai >= 0 && args[ai + 1] ? args[ai + 1] : "2021-05-11";
if (!file) {
  console.error("Usage: node scripts/load-fsa-boundaries.mjs fsa.json [--as-of YYYY-MM-DD] [--dry-run]");
  process.exit(1);
}
const PROVINCE = { 10: "NL", 11: "PE", 12: "NS", 13: "NB", 24: "QC", 35: "ON", 46: "MB", 47: "SK", 48: "AB", 59: "BC", 60: "YT", 61: "NT", 62: "NU" };

const fc = JSON.parse(readFileSync(file, "utf8"));
if (fc.type !== "FeatureCollection" || !Array.isArray(fc.features)) throw new Error("Expected a GeoJSON FeatureCollection");

const round = (c) => (typeof c[0] === "number" ? [Math.round(c[0] * 1e4) / 1e4, Math.round(c[1] * 1e4) / 1e4] : c.map(round));
const bbox = (c, b = [180, 90, -180, -90]) => {
  if (typeof c[0] === "number") { b[0] = Math.min(b[0], c[0]); b[1] = Math.min(b[1], c[1]); b[2] = Math.max(b[2], c[0]); b[3] = Math.max(b[3], c[1]); return b; }
  for (const x of c) bbox(x, b);
  return b;
};

const rows = [];
for (const f of fc.features) {
  const p = f.properties ?? {};
  const code = String(p.CFSAUID ?? p.FSA ?? p.fsa ?? "").toUpperCase();
  if (!/^[A-Z]\d[A-Z]$/.test(code) || !f.geometry) continue;
  const [x0, y0, x1, y1] = bbox(f.geometry.coordinates);
  if (x0 < -142 || x1 > -52 || y0 < 41 || y1 > 84) throw new Error(`${code} isn't in WGS84 longitude/latitude. Run mapshaper with -proj wgs84 first.`);
  rows.push({
    fsa: code,
    province: PROVINCE[Number(p.PRUID)] ?? p.PRNAME ?? null,
    geojson: { type: f.geometry.type, coordinates: round(f.geometry.coordinates) },
    center: { lng: Math.round(((x0 + x1) / 2) * 1e4) / 1e4, lat: Math.round(((y0 + y1) / 2) * 1e4) / 1e4 },
    geo_unit: "fsa",
    source: "Statistics Canada",
    source_version: "2021 Census FSA boundary file",
    as_of: asOf,
  });
}
console.log(`${rows.length} postal areas read from ${file}`);
if (dry || !rows.length) process.exit(0);

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your shell (never in a file you commit).");
for (let i = 0; i < rows.length; i += 100) {
  const res = await fetch(`${url}/rest/v1/fsa_boundaries?on_conflict=fsa`, {
    method: "POST",
    headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json", "content-profile": "sigmere", prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(rows.slice(i, i + 100)),
  });
  if (!res.ok) throw new Error(`Batch ${i / 100 + 1} failed: ${res.status} ${await res.text()}`);
  process.stdout.write(`\rLoaded ${Math.min(i + 100, rows.length)} / ${rows.length}`);
}
console.log("\nDone. The Area map draws shapes for these areas now.");
