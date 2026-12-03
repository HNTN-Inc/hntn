/**
 * "We read your business": turns a site's pages (and its Google Business Profile, when connected)
 * into sites.business_profile. Pure functions, no network; crawl.ts fetches the pages.
 * Every fact carries where it came from so the owner can see it and say "Not right?".
 */
import { classifyIndustry, servicesFor, type IndustryMatch } from "./industry.ts";

export interface Page {
  url: string;
  html: string;
}

export interface Fact<T> {
  value: T;
  /** plain words for the owner: "From your website", "Found on 14 pages", "From your Google profile" */
  source: string;
  confidence: "confirmed" | "probable";
}

export interface Address {
  line: string | null;
  city: string | null;
  region: string | null;
  postal: string | null;
  country: string | null;
}

export interface TagFound {
  kind: "ga4" | "google_ads" | "gtm" | "meta_pixel" | "linkedin" | "tiktok" | "clarity" | "ghl" | "hinton_tag" | "sigmere";
  id: string | null;
  pages: number;
  /** most times it loads on one page; > 1 = duplicate */
  max_per_page: number;
}

export interface GbpPlace {
  name: string;
  phone: string | null;
  address: string | null;
  primary_type: string | null;
  types: string[];
  hours: string[] | null;
  rating: number | null;
  reviews: number | null;
}

export interface BusinessProfile {
  v: 1;
  read_at: string;
  pages_read: number;
  name?: Fact<string>;
  phone?: Fact<string>;
  address?: Fact<Address>;
  industry?: Fact<{ group: string; key: string; label: string }>;
  services?: Fact<string[]>;
  service_area?: Fact<{ city: string | null; region: string | null; towns: string[] }>;
  hours?: Fact<string>;
  booking_tools?: Fact<string[]>;
  platform?: Fact<string>;
  tags?: Fact<TagFound[]>;
  model?: Fact<"leads" | "store">;
  prices?: Fact<string[]>;
  country?: Fact<string>;
  currency?: Fact<string>;
  timezone?: Fact<string>;
  /** owner corrections win over anything detected; kept across re-reads */
  edited?: string[];
}

// ---------------------------------------------------------------------------
// HTML helpers (regex is enough: we only read, never render)
// ---------------------------------------------------------------------------
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’" };
export const decodeEntities = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+\d*);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENT[e.toLowerCase()] ?? m;
  });
const stripTags = (s: string) => decodeEntities(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** Visible-ish text: drops scripts, styles, svg, comments. */
export function pageText(html: string): string {
  return stripTags(html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " "));
}
const first = (html: string, re: RegExp) => {
  const m = html.match(re);
  return m ? stripTags(m[1]!) : null;
};
export const titleOf = (html: string) => first(html, /<title[^>]*>([\s\S]*?)<\/title>/i);
const metaDesc = (html: string) => {
  const m = html.match(/<meta[^>]+name=["']description["'][^>]*>/i)?.[0];
  return m ? decodeEntities(m.match(/content=["']([^"']*)["']/i)?.[1] ?? "") : null;
};
const ogSiteName = (html: string) => {
  const m = html.match(/<meta[^>]+property=["']og:site_name["'][^>]*>/i)?.[0];
  return m ? decodeEntities(m.match(/content=["']([^"']*)["']/i)?.[1] ?? "") : null;
};
const headings = (html: string) => [...html.matchAll(/<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) => stripTags(m[2]!)).filter(Boolean);

/** Every JSON-LD object on the page, flattened (@graph and arrays). */
export function jsonLd(html: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (o: unknown) => {
        if (Array.isArray(o)) o.forEach(walk);
        else if (o && typeof o === "object") {
          out.push(o as Record<string, unknown>);
          const g = (o as Record<string, unknown>)["@graph"];
          if (g) walk(g);
        }
      };
      walk(JSON.parse(m[1]!.trim()));
    } catch {
      /* broken JSON-LD is common; skip it */
    }
  }
  return out;
}
const typesOf = (o: Record<string, unknown>) => ([] as unknown[]).concat(o["@type"] ?? []).map(String);
const BUSINESS_TYPES = /LocalBusiness|Organization|MedicalBusiness|MedicalClinic|Physician|Dentist|HealthAndBeautyBusiness|HomeAndConstructionBusiness|Plumber|Electrician|HVACBusiness|RoofingContractor|GeneralContractor|HousePainter|Locksmith|AutoRepair|LegalService|Attorney|RealEstateAgent|Store|ProfessionalService|ChildCare|Physiotherapy|MedicalOrganization|DaySpa|BeautySalon/;

// ---------------------------------------------------------------------------
// Phone, address, hours
// ---------------------------------------------------------------------------
/** North American numbers → "(604) 553-7000". */
export function formatPhone(raw: string): string | null {
  const d = raw.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (d.length !== 10 || /^[01]/.test(d)) return null;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

const PROVINCES: Record<string, string> = {
  AB: "Alberta", BC: "British Columbia", MB: "Manitoba", NB: "New Brunswick", NL: "Newfoundland and Labrador", NS: "Nova Scotia",
  NT: "Northwest Territories", NU: "Nunavut", ON: "Ontario", PE: "Prince Edward Island", QC: "Quebec", SK: "Saskatchewan", YT: "Yukon",
};
const PROVINCE_TZ: Record<string, string> = {
  AB: "America/Edmonton", BC: "America/Vancouver", MB: "America/Winnipeg", NB: "America/Moncton", NL: "America/St_Johns", NS: "America/Halifax",
  NT: "America/Yellowknife", NU: "America/Iqaluit", ON: "America/Toronto", PE: "America/Halifax", QC: "America/Toronto", SK: "America/Regina", YT: "America/Whitehorse",
};
const provinceCode = (s: string | null | undefined): string | null => {
  if (!s) return null;
  const t = s.trim();
  if (PROVINCES[t.toUpperCase()]) return t.toUpperCase();
  const hit = Object.entries(PROVINCES).find(([, n]) => n.toLowerCase() === t.toLowerCase());
  return hit ? hit[0] : null;
};
const POSTAL = /\b([ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z])\s?(\d[ABCEGHJ-NPRSTV-Z]\d)\b/i;

/** "20033 64 Avenue\nLangley, BC, V2Y 1M9\nCanada" or a PostalAddress object → Address. */
export function parseAddress(a: unknown): Address | null {
  if (!a) return null;
  if (typeof a === "object" && !Array.isArray(a)) {
    const o = a as Record<string, unknown>;
    const region = provinceCode(String(o.addressRegion ?? "")) ?? (o.addressRegion ? String(o.addressRegion) : null);
    const postal = o.postalCode ? String(o.postalCode).toUpperCase().replace(POSTAL, "$1 $2") : null;
    const country = String(o.addressCountry && typeof o.addressCountry === "object" ? (o.addressCountry as { name?: string }).name ?? "" : o.addressCountry ?? "");
    return {
      line: o.streetAddress ? String(o.streetAddress) : null,
      city: o.addressLocality ? String(o.addressLocality) : null,
      region,
      postal,
      country: /^(ca|can|canada)$/i.test(country) || (postal && POSTAL.test(postal)) ? "CA" : /^(us|usa|united states)/i.test(country) ? "US" : country || null,
    };
  }
  if (typeof a !== "string") return null;
  const s = a.replace(/\s*\n\s*/g, ", ").replace(/\s+/g, " ").trim();
  const pm = s.match(POSTAL);
  // "<line>, <City>, <PROV>[,] <postal>"
  const m = s.match(/^(.*?),\s*([A-Za-zÀ-ÿ.'’ -]+?),?\s+(AB|BC|MB|NB|NL|NS|NT|NU|ON|PE|QC|SK|YT|Alberta|British Columbia|Manitoba|New Brunswick|Newfoundland and Labrador|Nova Scotia|Ontario|Prince Edward Island|Quebec|Québec|Saskatchewan|Yukon)\b/i);
  return {
    line: m ? m[1]!.trim() : null,
    city: m ? m[2]!.trim() : null,
    region: m ? provinceCode(m[3]!.replace("Québec", "Quebec")) : null,
    postal: pm ? `${pm[1]!.toUpperCase()} ${pm[2]!.toUpperCase()}` : null,
    country: pm || (m && provinceCode(m[3])) ? "CA" : null,
  };
}

const DAY: Record<string, number> = { mo: 0, tu: 1, we: 2, th: 3, fr: 4, sa: 5, su: 6, monday: 0, tuesday: 1, wednesday: 2, thursday: 3, friday: 4, saturday: 5, sunday: 6 };
const DAY_NAME = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number) as [number, number];
  const ap = h >= 12 ? "pm" : "am";
  const h12 = h % 12 || 12;
  return m ? `${h12}:${String(m).padStart(2, "0")}${ap}` : `${h12}${ap}`;
};
/**
 * schema.org openingHours ("Mo 09:00-17:00, Tu 09:00-17:00", "Mo-Fr 09:00-17:00") or
 * OpeningHoursSpecification[] → "Mon–Fri 9am–5pm · Sat 10am–2pm".
 */
export function formatHours(input: unknown): string | null {
  const slots: (string | null)[] = Array(7).fill(null);
  const set = (days: number[], open: string, close: string) => days.forEach((d) => (slots[d] = `${clock(open)}–${clock(close)}`));
  const range = (a: string, b?: string) => {
    const s = DAY[a.toLowerCase()];
    const e = b ? DAY[b.toLowerCase()] : s;
    if (s === undefined || e === undefined) return [];
    return Array.from({ length: e - s + 1 }, (_, i) => s + i);
  };
  const items = ([] as unknown[]).concat(input ?? []);
  for (const it of items) {
    if (typeof it === "string") {
      for (const part of it.split(/\s*,\s*/)) {
        const m = part.trim().match(/^([A-Za-z]{2})(?:\s*-\s*([A-Za-z]{2}))?\s+(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
        if (m) set(range(m[1]!, m[2]), m[3]!, m[4]!);
      }
    } else if (it && typeof it === "object") {
      const o = it as Record<string, unknown>;
      const days = ([] as unknown[]).concat(o.dayOfWeek ?? []).map((d) => String(d).replace(/^https?:\/\/schema\.org\//, ""));
      if (o.opens && o.closes) set(days.flatMap((d) => range(d)), String(o.opens).slice(0, 5), String(o.closes).slice(0, 5));
    }
  }
  if (slots.every((s) => !s)) return null;
  const out: string[] = [];
  for (let i = 0; i < 7; ) {
    if (!slots[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < 7 && slots[j + 1] === slots[i]) j++;
    out.push(`${DAY_NAME[i]}${j > i ? `–${DAY_NAME[j]}` : ""} ${slots[i]}`);
    i = j + 1;
  }
  return out.join(" · ");
}

// ---------------------------------------------------------------------------
// Platform, tags, booking tools, store vs leads, prices
// ---------------------------------------------------------------------------
const PLATFORMS: [string, RegExp][] = [
  ["Shopify", /cdn\.shopify\.com|Shopify\.theme|myshopify\.com/i],
  ["Squarespace", /static1\.squarespace\.com|squarespace-cdn\.com|<!-- This is Squarespace/i],
  ["Wix", /static\.wixstatic\.com|wix-bolt|_wixCIDX|<meta[^>]+generator[^>]+Wix/i],
  ["GoHighLevel", /leadconnectorhq\.com|msgsndr\.com|highlevel/i],
  ["Webflow", /webflow\.(js|com)|data-wf-site/i],
  ["Duda", /dudaone|irp\.cdn-website\.com|dmAlbum/i],
  ["GoDaddy", /img1\.wsimg\.com|godaddy\.com\/websites/i],
  ["WordPress", /wp-content\/|wp-includes\/|<meta[^>]+generator[^>]+WordPress/i],
  ["Next.js", /\/_next\/static\//],
];

const BOOKING_TOOLS: [string, RegExp][] = [
  ["Jane App", /janeapp\.com/i],
  ["Calendly", /calendly\.com/i],
  ["Acuity", /acuityscheduling\.com|as\.me\//i],
  ["Square Appointments", /squareup\.com\/appointments|square\.site\/book/i],
  ["Setmore", /setmore\.com/i],
  ["Vagaro", /vagaro\.com/i],
  ["Mindbody", /mindbodyonline\.com|healcode/i],
  ["Housecall Pro", /housecallpro\.com/i],
  ["Jobber", /getjobber\.com/i],
  ["ServiceTitan", /servicetitan\.com/i],
  ["Booksy", /booksy\.com/i],
  ["Fresha", /fresha\.com/i],
  ["Cal.com", /cal\.com\//i],
  ["ClinicSense", /clinicsense\.com/i],
  ["Noterro", /noterro\.com/i],
  ["GoHighLevel calendar", /leadconnectorhq\.com\/widget\/(booking|group)|msgsndr\.com\/widget\/booking/i],
  ["Zocdoc", /zocdoc\.com/i],
];

const TAG_RULES: { kind: TagFound["kind"]; re: RegExp }[] = [
  { kind: "gtm", re: /googletagmanager\.com\/gtm\.js\?id=(GTM-[A-Z0-9]+)|['"](GTM-[A-Z0-9]{4,})['"]/g },
  { kind: "ga4", re: /gtag\(\s*['"]config['"]\s*,\s*['"](G-[A-Z0-9]{6,})['"]|googletagmanager\.com\/gtag\/js\?id=(G-[A-Z0-9]{6,})/g },
  { kind: "google_ads", re: /gtag\(\s*['"]config['"]\s*,\s*['"](AW-\d{6,})['"]|googletagmanager\.com\/gtag\/js\?id=(AW-\d{6,})/g },
  { kind: "meta_pixel", re: /fbq\(\s*['"]init['"]\s*,\s*['"](\d{8,})['"]/g },
  { kind: "linkedin", re: /_linkedin_partner_id\s*=\s*['"]?(\d+)|snap\.licdn\.com\/li\.lms-analytics/g },
  { kind: "tiktok", re: /ttq\.load\(\s*['"]([A-Z0-9]+)['"]|analytics\.tiktok\.com\/i18n\/pixel/g },
  { kind: "clarity", re: /clarity\.ms\/tag\/([a-z0-9]+)|\(window,\s*document,\s*["']clarity["'],\s*["']script["'],\s*["']([a-z0-9]+)["']/g },
  { kind: "ghl", re: /(?:leadconnectorhq|msgsndr)\.com\/(?:loader\.js|js\/form_embed\.js|widget\/form)/g },
  { kind: "hinton_tag", re: /tag\.hintonad\.com\/([a-z0-9]+)\.js/g },
  { kind: "sigmere", re: /tag\.sigmere\.com\/s\/([a-f0-9]{32})\.js/g },
];

/** Tags on one page: kind+id → times it loads. */
export function tagsOnPage(rawHtml: string): Map<string, number> {
  // Framework data blobs repeat script URLs as text (Next.js flight data, __NEXT_DATA__, Nuxt):
  // they don't load anything, so they don't count.
  const html = rawHtml
    .replace(/<script[^>]*>\s*self\.__next_f\.push[\s\S]*?<\/script>/gi, "")
    .replace(/<script[^>]+id=["'](__NEXT_DATA__|__NUXT_DATA__)["'][\s\S]*?<\/script>/gi, "");
  const out = new Map<string, number>();
  for (const { kind, re } of TAG_RULES) {
    for (const m of html.matchAll(re)) {
      const id = m.slice(1).find(Boolean) ?? null;
      const k = `${kind}|${id ?? ""}`;
      out.set(k, (out.get(k) ?? 0) + 1);
    }
  }
  // gtag.js loader + config for the same id is one install, not two
  for (const kind of ["ga4", "google_ads"] as const) {
    for (const [k, n] of out) {
      if (!k.startsWith(kind + "|") || n < 2) continue;
      const id = k.split("|")[1]!;
      const loads = (html.match(new RegExp(`gtag/js\\?id=${id}`, "g")) ?? []).length;
      const configs = (html.match(new RegExp(`['"]config['"]\\s*,\\s*['"]${id}['"]`, "g")) ?? []).length;
      out.set(k, Math.max(loads, configs, 1));
    }
  }
  return out;
}

const PRICE = /(?:\$\s?\d{2,5}(?:\.\d{2})?(?:\s?[-–]\s?\$?\s?\d{2,5}(?:\.\d{2})?)?)(?:\s?(?:\/|per)\s?(?:hour|hr|session|visit|treatment|month|mo))?/gi;

// ---------------------------------------------------------------------------
// The profile
// ---------------------------------------------------------------------------
const fact = <T>(value: T, source: string, confidence: Fact<T>["confidence"] = "confirmed"): Fact<T> => ({ value, source, confidence });
const pagesWord = (n: number) => (n === 1 ? "1 page" : `${n} pages`);

export function readBusiness(pages: Page[], opts: { domain: string; gbp?: GbpPlace | null; now?: Date } = { domain: "" }): BusinessProfile {
  const gbp = opts.gbp ?? null;
  const profile: BusinessProfile = { v: 1, read_at: (opts.now ?? new Date()).toISOString(), pages_read: pages.length };
  if (pages.length === 0 && !gbp) return profile;
  const home = pages[0];
  const ld = pages.flatMap((p) => jsonLd(p.html));
  const biz = ld.find((o) => typesOf(o).some((t) => BUSINESS_TYPES.test(t)) && (o.address || o.telephone)) ?? ld.find((o) => typesOf(o).some((t) => BUSINESS_TYPES.test(t)));
  const texts = pages.map((p) => pageText(p.html));
  const allText = texts.join("\n");

  // Name
  const ldName = (biz?.name ?? biz?.legalName) as string | undefined;
  if (gbp?.name) profile.name = fact(gbp.name, "From your Google profile");
  else if (ldName) profile.name = fact(String(ldName), "From your website");
  else if (home) {
    const n = ogSiteName(home.html) ?? titleOf(home.html)?.split(/\s[|–—·:-]\s/)[0] ?? null;
    if (n) profile.name = fact(n.trim(), "From your homepage title", "probable");
  }

  // Phone: GBP, then schema, then the most-used tel: link
  const telCounts = new Map<string, number>();
  for (const p of pages) for (const m of p.html.matchAll(/href=["']tel:([^"']+)["']/gi)) {
    const f = formatPhone(decodeURIComponent(m[1]!));
    if (f) telCounts.set(f, (telCounts.get(f) ?? 0) + 1);
  }
  const topTel = [...telCounts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const ldPhone = biz?.telephone ? formatPhone(String(biz.telephone)) : null;
  if (gbp?.phone && formatPhone(gbp.phone)) profile.phone = fact(formatPhone(gbp.phone)!, "From your Google profile");
  else if (ldPhone) profile.phone = fact(ldPhone, "From your website");
  else if (topTel) profile.phone = fact(topTel, "From your call buttons");
  else {
    const m = allText.match(/\(?\b[2-9]\d{2}\)?[\s.-]?[2-9]\d{2}[\s.-]?\d{4}\b/);
    if (m && formatPhone(m[0])) profile.phone = fact(formatPhone(m[0])!, "Found in your page text", "probable");
  }

  // Address
  const addr = parseAddress(gbp?.address ?? biz?.address ?? null);
  if (addr && (addr.city || addr.postal)) profile.address = fact(addr, gbp?.address ? "From your Google profile" : "From your website");
  else {
    const m = allText.match(new RegExp(`\\d{1,6}[^\\n,]{3,60},\\s*[A-Za-zÀ-ÿ.' -]{2,40},?\\s+(?:${Object.keys(PROVINCES).join("|")})\\b,?\\s*${POSTAL.source}`, "i"));
    const a = m ? parseAddress(m[0]) : null;
    if (a?.city) profile.address = fact(a, "Found in your page text", "probable");
  }

  // Country / currency / timezone
  const region = profile.address?.value.region ?? null;
  const country = profile.address?.value.country ?? (/\.ca$/.test(opts.domain) ? "CA" : null);
  if (country) {
    profile.country = fact(country, profile.address ? "From your address" : "From your web address (.ca)", profile.address?.confidence ?? "probable");
    profile.currency = fact(country === "CA" ? "CAD" : country === "US" ? "USD" : "CAD", "From your country", profile.country.confidence);
  }
  if (country === "CA" && region && PROVINCE_TZ[region]) profile.timezone = fact(PROVINCE_TZ[region]!, "From your province", profile.address?.confidence ?? "probable");

  // Hours
  const hours = gbp?.hours?.length ? gbp.hours.join(" · ") : formatHours(biz?.openingHoursSpecification ?? biz?.openingHours);
  if (hours) profile.hours = fact(hours, gbp?.hours?.length ? "From your Google profile" : "From your website");

  // Platform
  const homeHtml = home?.html ?? "";
  const platform = PLATFORMS.find(([, re]) => re.test(homeHtml))?.[0];
  if (platform) profile.platform = fact(platform, "Detected");

  // Tags (with duplicates)
  const agg = new Map<string, TagFound>();
  for (const p of pages) {
    for (const [k, n] of tagsOnPage(p.html)) {
      const [kind, id] = k.split("|") as [TagFound["kind"], string];
      const t = agg.get(k) ?? { kind, id: id || null, pages: 0, max_per_page: 0 };
      t.pages++;
      t.max_per_page = Math.max(t.max_per_page, n);
      agg.set(k, t);
    }
  }
  if (pages.length) profile.tags = fact([...agg.values()], `Detected on ${pagesWord(pages.length)}`);

  // Booking tools
  const booking = BOOKING_TOOLS.filter(([, re]) => pages.some((p) => re.test(p.html))).map(([n]) => n);
  if (booking.length) profile.booking_tools = fact(booking, "Found on your site");

  // Store vs leads
  // Real shop signs only: product markup, a visible "Add to cart" button, product links. Builders ship cart code on every site.
  const storeSignals = pages.filter((p, i) => /"@type"\s*:\s*"Product"|cdn\.shopify\.com|woocommerce-product/i.test(p.html) || /\badd to (cart|bag)\b/i.test(texts[i]!) || (p.html.match(/href=["'][^"']*\/products?\/[^"']+["']/gi) ?? []).length >= 3).length;
  if (pages.length) profile.model = fact(storeSignals >= Math.max(2, pages.length / 3) || platform === "Shopify" ? "store" : "leads", storeSignals >= Math.max(2, pages.length / 3) || platform === "Shopify" ? `Shop signs on ${pagesWord(storeSignals)}` : "No online shop found, so leads are calls, forms and bookings", "probable");

  // Industry: Google category first, then words on the site
  const match: IndustryMatch | null = classifyIndustry({
    gbpTypes: gbp ? [gbp.primary_type, ...gbp.types].filter(Boolean) as string[] : [],
    schemaTypes: biz ? typesOf(biz) : [],
    title: [home ? titleOf(home.html) : "", home ? metaDesc(home.html) : "", ...(home ? headings(home.html).slice(0, 6) : [])].join(" "),
    text: allText,
  });
  if (match) profile.industry = fact({ group: match.group, key: match.key, label: match.label }, match.from === "gbp" ? "From your Google profile category" : match.from === "schema" ? "From your website" : "From the words on your site", match.from === "text" ? "probable" : "confirmed");

  // Services
  const services = servicesFor(match?.key ?? null, pages.map((p) => ({ url: p.url, headings: headings(p.html), links: [...p.html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => stripTags(m[1]!)) })), allText);
  if (services.length) profile.services = fact(services, "From your service pages");

  // Service area
  const townRuns = allText.match(/\b(?:serving|servicing|service areas?:?|proudly serving)\s+[A-Z][\w' -]+(?:,\s*(?:and\s+)?[A-Z][\w' -]+){0,12}/g) ?? [];
  const townList = townRuns
    .flatMap((s) => s.replace(/^(proudly serving|serving|servicing|service areas?:?)\s+/i, "").split(/,\s*(?:and\s+)?|\s+and\s+/))
    .map((t) => t.trim().replace(/\s+(and|area|areas|region)$/i, ""))
    .filter((t) => /^[A-Z][A-Za-z' -]{2,30}$/.test(t));
  const towns = [...new Set(townList)].slice(0, 12);
  if (profile.address?.value.city || towns.length) {
    profile.service_area = fact({ city: profile.address?.value.city ?? null, region, towns }, towns.length ? "From your address and the towns named on your site" : "From your address", towns.length ? "confirmed" : "probable");
  }

  // Published prices
  const prices = [...new Set(texts.flatMap((t) => t.match(PRICE) ?? []).map((s) => s.replace(/\s+/g, " ").trim()))].slice(0, 6);
  if (prices.length) profile.prices = fact(prices, "Found on your site");

  return profile;
}

/** Owner edits survive a re-read: fields in `edited` keep the old value. */
export function mergeProfiles(prev: BusinessProfile | null | undefined, next: BusinessProfile): BusinessProfile {
  if (!prev?.edited?.length) return next;
  const out = { ...next, edited: prev.edited } as BusinessProfile & Record<string, unknown>;
  for (const k of prev.edited) out[k] = (prev as unknown as Record<string, unknown>)[k];
  return out;
}

/** Problems a first read can already see (duplicates, booking off-site). Feeds the Phase 3 tracking check. */
export function readProblems(p: BusinessProfile): { code: string; title: string }[] {
  const out: { code: string; title: string }[] = [];
  const NAMES: Record<TagFound["kind"], string> = {
    ga4: "Google Analytics", google_ads: "Google Ads tag", gtm: "Google Tag Manager", meta_pixel: "Meta pixel", linkedin: "LinkedIn tag",
    tiktok: "TikTok pixel", clarity: "Microsoft Clarity", ghl: "GoHighLevel form script", hinton_tag: "Hinton tag", sigmere: "Sigmere tag",
  };
  for (const t of p.tags?.value ?? []) {
    if (t.max_per_page > 1 && t.kind !== "ghl") out.push({ code: `duplicate_${t.kind}`, title: `${NAMES[t.kind]} loads ${t.max_per_page} times on some pages, so it double-counts.` });
  }
  const ids = (k: TagFound["kind"]) => new Set((p.tags?.value ?? []).filter((t) => t.kind === k).map((t) => t.id));
  for (const k of ["ga4", "meta_pixel"] as const) if (ids(k).size > 1) out.push({ code: `multiple_${k}`, title: `${ids(k).size} different ${NAMES[k]} ids are installed.` });
  const offsite = (p.booking_tools?.value ?? []).filter((b) => b !== "GoHighLevel calendar");
  if (offsite.length) out.push({ code: "booking_offsite", title: `Bookings finish on ${offsite.join(", ")}, so only the click to book is counted until it's connected.` });
  return out;
}

export const PROVINCE_NAMES = PROVINCES;
