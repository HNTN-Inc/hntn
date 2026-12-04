/**
 * Fetches a site's homepage + up to 15 internal pages for the business read (Node only).
 * Safe by construction: http(s) only, ports 80/443, the site's own host (and www/apex),
 * public IPs only (checked on every redirect), size and time limits, no cookies.
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { Page } from "./detect.ts";

const UA = "Mozilla/5.0 (compatible; SigmereBot/1.0; +https://sigmere.com/bot)";
const MAX_BYTES = 1_500_000;
const PAGE_TIMEOUT = 8_000;
const PRIORITY = /service|treatment|what-we-do|contact|about|book|appointment|pricing|price|rates|fees|location|area|team|faq/i;
const SKIP = /\.(pdf|jpe?g|png|gif|webp|svg|zip|mp4|mp3|docx?|xlsx?)$|\/(wp-admin|wp-login|cart|checkout|account|login|signin|feed|tag|author)\b|^mailto:|^tel:|^javascript:/i;

export function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number) as [number, number];
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:") && isPrivateIp(v.slice(7));
}

const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");

async function safeUrl(u: URL, domain: string): Promise<boolean> {
  if (!/^https?:$/.test(u.protocol) || (u.port && u.port !== "80" && u.port !== "443")) return false;
  if (bare(u.hostname) !== bare(domain)) return false;
  if (isIP(u.hostname)) return false;
  try {
    const addrs = await lookup(u.hostname, { all: true });
    return addrs.length > 0 && addrs.every((a) => !isPrivateIp(a.address));
  } catch {
    return false;
  }
}

async function fetchPage(start: URL, domain: string): Promise<Page | null> {
  let url = start;
  for (let hop = 0; hop < 4; hop++) {
    if (!(await safeUrl(url, domain))) return null;
    const res = await fetch(url, { redirect: "manual", headers: { "User-Agent": UA, Accept: "text/html" }, signal: AbortSignal.timeout(PAGE_TIMEOUT) }).catch(() => null);
    if (!res) return null;
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, url);
      continue;
    }
    if (!res.ok || !/text\/html|application\/xhtml/i.test(res.headers.get("content-type") ?? "")) return null;
    const reader = res.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) {
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
    return { url: url.toString(), html: new TextDecoder().decode(Buffer.concat(chunks)) };
  }
  return null;
}

/** Internal links on a page, most useful first. */
export function internalLinks(page: Page, domain: string): string[] {
  const base = new URL(page.url);
  const seen = new Set<string>();
  const out: { href: string; score: number }[] = [];
  for (const m of page.html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const raw = m[1]!.trim();
    if (SKIP.test(raw)) continue;
    let u: URL;
    try {
      u = new URL(raw, base);
    } catch {
      continue;
    }
    if (bare(u.hostname) !== bare(domain) || SKIP.test(u.pathname)) continue;
    u.hash = "";
    u.search = "";
    const key = bare(u.hostname) + u.pathname.replace(/\/$/, "").toLowerCase();
    if (seen.has(key) || key === bare(base.hostname) + base.pathname.replace(/\/$/, "").toLowerCase()) continue;
    seen.add(key);
    const text = m[2]!.replace(/<[^>]+>/g, " ");
    out.push({ href: u.toString(), score: (PRIORITY.test(u.pathname) ? 2 : 0) + (PRIORITY.test(text) ? 1 : 0) - u.pathname.split("/").length * 0.1 });
  }
  return out.sort((a, b) => b.score - a.score).map((x) => x.href);
}

export async function crawlSite(domain: string, maxPages = 16): Promise<Page[]> {
  const home = (await fetchPage(new URL(`https://${domain}/`), domain)) ?? (await fetchPage(new URL(`https://www.${bare(domain)}/`), domain));
  if (!home) return [];
  const links = internalLinks(home, domain).slice(0, maxPages - 1);
  const pages: Page[] = [home];
  for (let i = 0; i < links.length; i += 4) {
    const batch = await Promise.all(links.slice(i, i + 4).map((l) => fetchPage(new URL(l), domain)));
    // Several links can redirect to the same page: keep one copy.
    for (const p of batch) if (p && !pages.some((x) => x.url.replace(/\/$/, "") === p.url.replace(/\/$/, ""))) pages.push(p);
  }
  return pages;
}

/**
 * One page of the site by path (for page-type detection). Same safety rules as the crawl; never fetches
 * cart, checkout, account or login pages.
 */
export async function fetchSitePage(path: string, domain: string): Promise<Page | null> {
  if (!path.startsWith("/") || SKIP.test(path)) return null;
  let u: URL;
  try {
    u = new URL(path, `https://${bare(domain)}/`);
  } catch {
    return null;
  }
  return (await fetchPage(u, domain)) ?? (await fetchPage(new URL(path, `https://www.${bare(domain)}/`), domain));
}
