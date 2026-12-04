/**
 * Collect pipeline, the pure part (spec §5): validate, drop bots, geo, classify source, build leads,
 * spam check. The database part (sessionise, dedupe, repeated submissions, cross-device merge) is
 * sigmere.ingest() in supabase/migrations.
 */
import { EVENT_TYPES, type EventType, type LeadKind } from "./types.ts";
import type { WireBatch } from "./wire.ts";
import { classifySource, type ClassifiedSource } from "./source.ts";
import { botReason, parseUa } from "./ua.ts";
import { fsaFromPostal, sanitiseFields } from "./fields.ts";
import { identityHashes } from "./hash.ts";
import { spamReason } from "./spam.ts";

export interface SiteForIngest {
  id: string;
  domain: string;
  allowed_origins: string[];
  cross_domains: string[];
  excluded_paths: string[];
  test_mode: boolean;
}

export interface IngestContext {
  site: SiteForIngest;
  ua: string;
  /** Origin (or Referer) header of the request. */
  origin: string | null;
  /** Geo from the edge (Vercel x-vercel-ip-* headers). The raw IP is never passed in. */
  geo: { country?: string | null; region?: string | null; city?: string | null; postal?: string | null };
  now: number;
}

export interface IngestEvent {
  ts: string;
  type: EventType;
  url: string | null;
  path: string | null;
  referrer: string | null;
  props: Record<string, unknown>;
}

export interface IngestLead {
  kind: LeadKind;
  ts: string;
  fields_safe: Record<string, string>;
  postal_code: string | null;
  fsa: string | null;
  is_spam: boolean;
  spam_reason: string | null;
  is_test: boolean;
  email_sha256: string | null;
  phone_sha256: string | null;
}

export interface IngestBatch {
  site_id: string;
  visitor_id: string;
  session_id: string;
  consent_state: "granted" | "denied" | "unknown";
  device: string;
  browser: string;
  in_app: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  fsa_approx: string | null;
  source: ClassifiedSource | null;
  events: IngestEvent[];
  leads: IngestLead[];
}

export type PrepareResult = { ok: true; batch: IngestBatch } | { ok: false; reason: string; status: number };

const ID = /^[A-Za-z0-9_-]{8,64}$/;
const TYPES = new Set<string>(EVENT_TYPES);
const MAX_EVENTS = 100;
const LEAD_KIND: Partial<Record<EventType, LeadKind>> = {
  tel_tap: "call",
  form_submit: "form",
  booking_confirm: "booking",
  sms_tap: "chat",
  whatsapp_tap: "chat",
};

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
};
const under = (h: string, d: string) => h === d || h.endsWith(`.${d}`);

/** The request must come from the site's own domain (or a listed one). Test mode also allows localhost. */
export function originAllowed(site: SiteForIngest, origin: string | null): boolean {
  if (!origin) return false;
  const h = hostOf(origin);
  if (!h) return false;
  if (site.test_mode && (h === "localhost" || h === "127.0.0.1")) return true;
  const allowed = [site.domain, ...site.allowed_origins, ...site.cross_domains].map((d) => d.toLowerCase().replace(/^www\./, ""));
  return allowed.some((d) => under(h, d));
}

/**
 * The hostname to put in the "Unverified domain" queue, or null when it isn't a real public site
 * (localhost, IP addresses, file:, browser extensions).
 */
export function unverifiedHost(origin: string | null): { host: string; path: string | null } | null {
  if (!origin) return null;
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || /^[\d.]+$/.test(host) || host.endsWith(".localhost") || host.endsWith(".local")) return null;
  return { host, path: u.pathname === "/" ? null : u.pathname.slice(0, 300) };
}

function pathOf(u: string): string | null {
  try {
    return new URL(u).pathname.slice(0, 500);
  } catch {
    return null;
  }
}

function decode(v: string | null | undefined): string | null {
  if (!v) return null;
  try {
    return decodeURIComponent(v).slice(0, 100);
  } catch {
    return v.slice(0, 100);
  }
}

function cleanProps(p: unknown): Record<string, unknown> {
  if (!p || typeof p !== "object" || Array.isArray(p)) return {};
  const s = JSON.stringify(p);
  return s.length > 4000 ? { truncated: true } : (p as Record<string, unknown>);
}

export async function prepareBatch(raw: unknown, ctx: IngestContext): Promise<PrepareResult> {
  const b = raw as Partial<WireBatch>;
  if (!b || typeof b !== "object" || !Array.isArray(b.e)) return { ok: false, reason: "bad_payload", status: 400 };
  if (typeof b.v !== "string" || !ID.test(b.v) || typeof b.s !== "string" || !ID.test(b.s)) return { ok: false, reason: "bad_ids", status: 400 };
  if (!originAllowed(ctx.site, ctx.origin)) return { ok: false, reason: "origin", status: 403 };

  const eventTs = b.e.map((e) => Number(e?.ts)).filter(Number.isFinite);
  const bot = botReason(ctx.ua, { webdriver: b.wd === 1, loadTs: b.lt, eventTs, now: ctx.now });
  if (bot) return { ok: false, reason: `bot:${bot}`, status: 202 };

  const consent = b.c === "g" ? "granted" : b.c === "d" ? "denied" : "unknown";
  const canStore = consent !== "denied";
  const ua = parseUa(ctx.ua);
  const excluded = ctx.site.excluded_paths.filter(Boolean);

  const events: IngestEvent[] = [];
  const leads: IngestLead[] = [];
  for (const e of b.e.slice(0, MAX_EVENTS)) {
    if (!e || !TYPES.has(e.t)) continue;
    const ts = Number(e.ts);
    if (!Number.isFinite(ts) || ts < ctx.now - 24 * 3600_000 || ts > ctx.now + 5 * 60_000) continue;
    const url = typeof e.u === "string" ? e.u.slice(0, 2000) : null;
    const path = url ? pathOf(url) : null;
    if (path && excluded.some((x) => path.startsWith(x))) continue;
    const props = cleanProps(e.p);
    let fieldsSafe: Record<string, string> = {};
    if (e.t === "form_submit") {
      // Values only with consent, and only the safe fields, whatever the browser sent.
      fieldsSafe = canStore ? (sanitiseFields(props.fields) as Record<string, string>) : {};
      delete props.fields;
    }
    const type = e.t as EventType;
    events.push({ ts: new Date(ts).toISOString(), type, url, path, referrer: typeof e.r === "string" ? e.r.slice(0, 1000) : null, props });

    const kind = LEAD_KIND[type];
    if (kind) {
      const hashes = canStore ? await identityHashes(fieldsSafe) : { email_sha256: null, phone_sha256: null };
      const reason =
        kind === "form" ? spamReason({ fields: fieldsSafe, honeypotFilled: props.hp === 1, fillMs: typeof props.ms === "number" ? props.ms : undefined }) : null;
      leads.push({
        kind,
        ts: new Date(ts).toISOString(),
        fields_safe: fieldsSafe,
        postal_code: fieldsSafe.postal_code ?? null,
        fsa: fsaFromPostal(fieldsSafe.postal_code),
        is_spam: !!reason,
        spam_reason: reason,
        is_test: ctx.site.test_mode || props.test === 1 || props.test === true,
        ...hashes,
      });
    }
  }
  if (events.length === 0) return { ok: false, reason: "no_events", status: 202 };

  let source: ClassifiedSource | null = null;
  if (b.n === 1 || b.a) {
    source = classifySource({
      params: b.a?.q ?? {},
      referrer: b.a?.r ?? "",
      ua: ctx.ua,
      siteDomain: ctx.site.domain,
      ownDomains: ctx.site.cross_domains,
    });
  }

  const country = ctx.geo.country ?? null;
  return {
    ok: true,
    batch: {
      site_id: ctx.site.id,
      visitor_id: b.v,
      session_id: b.s,
      consent_state: consent,
      device: ua.device,
      browser: ua.browser,
      in_app: ua.in_app,
      country,
      region: ctx.geo.region ?? null,
      city: decode(ctx.geo.city),
      fsa_approx: country === "CA" ? fsaFromPostal(ctx.geo.postal) : null,
      source,
      events,
      leads,
    },
  };
}
