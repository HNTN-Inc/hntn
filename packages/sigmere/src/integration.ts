/**
 * The integration foundation (DIRECTION.md §2): API tokens, scopes, the Connect flow's checks, webhook signing
 * and retries, white-label. Pure functions, no I/O: the app and its tests share them.
 */
import { sha256Hex } from "./hash.ts";

// ---------------------------------------------------------------------------
// Scopes and events
// ---------------------------------------------------------------------------
export const SCOPES = {
  read: "Read workspaces, sites, leads, sources and the accuracy scorecard",
  "write:outcomes": "Send back what happened to a lead (booked, showed, won, lost)",
  "write:clients": "Add client workspaces and sites (agency keys only)",
} as const;
export type Scope = keyof typeof SCOPES;
export const CONNECT_SCOPES: Scope[] = ["read", "write:outcomes"];

export function parseScopes(input: string | string[] | null | undefined, allowed: readonly Scope[] = Object.keys(SCOPES) as Scope[]): Scope[] | null {
  const list = (Array.isArray(input) ? input : String(input ?? "").split(/[\s,]+/)).map((s) => s.trim()).filter(Boolean);
  if (!list.length) return null;
  const out = new Set<Scope>();
  for (const s of list) {
    if (!(allowed as readonly string[]).includes(s)) return null;
    out.add(s as Scope);
  }
  return [...out];
}
export const hasScope = (scopes: readonly string[], need: Scope) => scopes.includes(need);

export const EVENTS = {
  "lead.created": "A new lead (form, call, booking). Spam and duplicates are left out; test leads carry test: true.",
  "lead.outcome": "A lead was booked, showed, won or lost (from the CRM, the owner, or the API).",
  "accuracy.changed": "A site moved between checking, accurate and degraded.",
  "tag.silent": "A site's tag stopped reporting for 24 hours.",
} as const;
export type EventName = keyof typeof EVENTS;
export const isEvent = (e: string): e is EventName => e in EVENTS;

// ---------------------------------------------------------------------------
// Tokens: sgk_ (API key), sgc_ (Connect token), sgs_ (Connect app secret), code. Only hashes are stored.
// ---------------------------------------------------------------------------
const ALPHABET = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function randomString(n: number): string {
  const out: string[] = [];
  // rejection sampling keeps every character equally likely
  while (out.length < n) {
    for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) {
      if (b < 256 - (256 % ALPHABET.length) && out.length < n) out.push(ALPHABET[b % ALPHABET.length]!);
    }
  }
  return out.join("");
}

export type TokenKind = "key" | "connect" | "secret" | "code" | "client";
const PREFIX: Record<TokenKind, string> = { key: "sgk_", connect: "sgc_", secret: "sgs_", code: "sgo_", client: "sgi_" };

export async function newToken(kind: TokenKind): Promise<{ token: string; prefix: string; hash: string }> {
  const token = PREFIX[kind] + randomString(kind === "client" ? 20 : 40);
  return { token, prefix: token.slice(0, 12), hash: await sha256Hex(token) };
}
export const hashToken = (t: string) => sha256Hex(t);

/** "Authorization: Bearer sgk_…" → the token, if it looks like one of ours. */
export function bearerToken(header: string | null): string | null {
  const m = /^Bearer\s+(sg[kc]_[A-Za-z0-9]{40})\s*$/.exec(header ?? "");
  return m ? m[1]! : null;
}

// PKCE (S256): the app may send code_challenge; the token call must then send the verifier.
export async function pkceChallenge(verifier: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  return b64url(d);
}
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// ---------------------------------------------------------------------------
// URLs: Connect redirects and webhook endpoints
// ---------------------------------------------------------------------------
const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal|.*\.localhost|metadata\.google\.internal)$/i;
const IP_LITERAL = /^(\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:.]+\])$/i;

/** Redirect URIs: https (http only for localhost while developing), no fragment, no credentials. */
export function validRedirectUri(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.hash || u.username || u.password || raw.length > 300) return false;
    if (u.protocol === "https:") return true;
    return u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1");
  } catch { return false; }
}
/** The redirect must be one the app registered, character for character. */
export const redirectAllowed = (registered: readonly string[], given: string) => registered.includes(given);

/** Webhook URLs: https to a public host name. No IPs, no internal names, no credentials. */
export function validWebhookUrl(raw: string): { ok: true; url: string } | { ok: false; reason: string } {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return { ok: false, reason: "That isn't a web address." }; }
  if (u.protocol !== "https:") return { ok: false, reason: "Webhook addresses must start with https://" };
  if (u.username || u.password) return { ok: false, reason: "Leave the user name and password out of the address." };
  if (IP_LITERAL.test(u.hostname) || PRIVATE_HOST.test(u.hostname) || !u.hostname.includes(".")) return { ok: false, reason: "Use a public host name, not an IP address or internal name." };
  if (u.port && u.port !== "443") return { ok: false, reason: "Use the standard https port." };
  if (u.href.length > 500) return { ok: false, reason: "That address is too long." };
  return { ok: true, url: u.href };
}

// ---------------------------------------------------------------------------
// Webhook signing (Standard Webhooks: webhook-id, webhook-timestamp, webhook-signature "v1,<base64>")
// ---------------------------------------------------------------------------
export function newWebhookSecret(): string {
  return "whsec_" + btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24))));
}
export async function signWebhook(secret: string, id: string, ts: number, body: string): Promise<string> {
  const key = Uint8Array.from(atob(secret.replace(/^whsec_/, "")), (c) => c.charCodeAt(0));
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${id}.${ts}.${body}`)));
  return `v1,${btoa(String.fromCharCode(...mac))}`;
}
export async function webhookHeaders(secret: string, id: string, body: string, now = Date.now()): Promise<Record<string, string>> {
  const ts = Math.floor(now / 1000);
  return {
    "content-type": "application/json",
    "user-agent": "Sigmere-Webhooks/1",
    "webhook-id": id,
    "webhook-timestamp": String(ts),
    "webhook-signature": await signWebhook(secret, id, ts, body),
  };
}

/** Minutes to wait after each failed attempt; after the last one the delivery is marked failed. */
export const RETRY_MINUTES = [1, 5, 30, 120, 360, 720, 1440] as const;
export function nextAttempt(attemptsSoFar: number, now: Date): Date | null {
  const m = RETRY_MINUTES[attemptsSoFar - 1];
  return m == null ? null : new Date(now.getTime() + m * 60_000);
}
/** 2xx = delivered. 410 Gone = the receiver asked us to stop. Everything else is retried. */
export function deliveryVerdict(status: number | null): "sent" | "retry" | "gone" {
  if (status != null && status >= 200 && status < 300) return "sent";
  if (status === 410) return "gone";
  return "retry";
}
/** An endpoint failing every delivery for 3 days is switched off (and the owner can switch it back on). */
export const DISABLE_AFTER_HOURS = 72;

// ---------------------------------------------------------------------------
// Paging: an opaque cursor over (ts desc, id desc)
// ---------------------------------------------------------------------------
export function encodeCursor(ts: string, id: string): string {
  return b64url(new TextEncoder().encode(`${ts}|${id}`));
}
export function decodeCursor(c: string | null): { ts: string; id: string } | null {
  if (!c || c.length > 200) return null;
  try {
    const s = atob(c.replace(/-/g, "+").replace(/_/g, "/"));
    const [ts, id] = s.split("|");
    if (!ts || !id || Number.isNaN(Date.parse(ts)) || !/^[0-9a-f-]{36}$/.test(id)) return null;
    return { ts, id };
  } catch { return null; }
}
export function clampLimit(raw: string | null, def = 50, max = 200): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? Math.min(n, max) : def;
}
/** ?since=2026-12-01 or an ISO time → Date, or null. Dates without a time mean midnight UTC. */
export function parseTime(raw: string | null): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

// ---------------------------------------------------------------------------
// Outcomes in through the API
// ---------------------------------------------------------------------------
export const API_STAGES = ["booked", "showed", "won", "lost"] as const;
export type ApiStage = (typeof API_STAGES)[number];
export interface OutcomeInput { site_id: string; lead_id?: string; sg_vid?: string; email?: string; phone?: string; stage: ApiStage; value_cents?: number | null; at?: string }

export function parseOutcome(body: unknown): { ok: true; value: OutcomeInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Send a JSON object." };
  const b = body as Record<string, unknown>;
  const str = (k: string) => (typeof b[k] === "string" && (b[k] as string).trim() ? (b[k] as string).trim() : undefined);
  const site_id = str("site_id");
  if (!site_id || !/^[0-9a-f-]{36}$/.test(site_id)) return { ok: false, error: "site_id is required." };
  const stage = str("stage");
  if (!stage || !(API_STAGES as readonly string[]).includes(stage)) return { ok: false, error: `stage must be one of ${API_STAGES.join(", ")}.` };
  const lead_id = str("lead_id"), sg_vid = str("sg_vid"), email = str("email"), phone = str("phone");
  if (lead_id && !/^[0-9a-f-]{36}$/.test(lead_id)) return { ok: false, error: "lead_id isn't a lead id." };
  if (sg_vid && !/^[A-Za-z0-9_-]{8,64}$/.test(sg_vid)) return { ok: false, error: "sg_vid isn't a Sigmere visitor id." };
  if (!lead_id && !sg_vid && !email && !phone) return { ok: false, error: "Say which lead: lead_id, sg_vid, email or phone." };
  let value_cents: number | null = null;
  if (b.value_cents != null) {
    if (typeof b.value_cents !== "number" || !Number.isInteger(b.value_cents) || b.value_cents < 0 || b.value_cents > 1_000_000_000) return { ok: false, error: "value_cents must be a whole number of cents." };
    if (stage !== "won") return { ok: false, error: "value_cents only goes with stage won." };
    value_cents = b.value_cents;
  }
  const at = str("at");
  if (at && (Number.isNaN(Date.parse(at)) || Date.parse(at) > Date.now() + 5 * 60_000)) return { ok: false, error: "at must be an ISO time, not in the future." };
  return { ok: true, value: { site_id, lead_id, sg_vid, email, phone, stage: stage as ApiStage, value_cents, at } };
}

const RANK: Record<string, number> = { new: 0, unknown: 0, booked: 1, showed: 2, won: 3, lost: 3 };
/** Same rule as CRM sync: never move a lead backwards (lost can always be set), and skip exact repeats. */
export function outcomeChanges(current: { status: string; value_cents: number | null }, next: { stage: ApiStage; value_cents: number | null }): boolean {
  const same = current.status === next.stage && (next.stage !== "won" || current.value_cents === next.value_cents);
  const backwards = next.stage !== "lost" && (RANK[current.status] ?? 0) > (RANK[next.stage] ?? 0);
  return !same && !backwards;
}

// ---------------------------------------------------------------------------
// White-label (spec 8.5): one config per agency, used when switched on.
// ---------------------------------------------------------------------------
export interface WhiteLabel {
  enabled: boolean;
  name: string; // the agency, e.g. "Hinton Ad"
  product_names: { tag: string; ai: string; app: string };
  logo_url: string | null;
  colors: { accent: string | null };
  tag_domain: string | null; // e.g. tag.hintonad.com (CNAME); used only once Sigmere has verified it
  tag_domain_verified: boolean;
}
export const SIGMERE_BRAND: WhiteLabel = {
  enabled: false, name: "Sigmere", product_names: { tag: "Sigmere tag", ai: "Sigmere AI", app: "Sigmere" },
  logo_url: null, colors: { accent: null }, tag_domain: null, tag_domain_verified: false,
};

export function normaliseWhiteLabel(input: Record<string, unknown>): { ok: true; value: Omit<WhiteLabel, "tag_domain_verified"> } | { ok: false; error: string } {
  const s = (v: unknown, max = 60) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const name = s(input.name);
  if (!name) return { ok: false, error: "Add the agency name." };
  const pn = (input.product_names ?? {}) as Record<string, unknown>;
  const logo = s(input.logo_url, 300) || null;
  if (logo) {
    try { if (new URL(logo).protocol !== "https:") return { ok: false, error: "The logo address must start with https://" }; }
    catch { return { ok: false, error: "The logo address isn't a web address." }; }
  }
  const accent = s((input.colors as Record<string, unknown> | undefined)?.accent, 7) || null;
  if (accent && !/^#[0-9a-fA-F]{6}$/.test(accent)) return { ok: false, error: "Colour must look like #1A7F5A." };
  const td = s(input.tag_domain, 120).toLowerCase() || null;
  if (td && !/^[a-z0-9-]+(\.[a-z0-9-]+){2,}$/.test(td)) return { ok: false, error: "The tag domain should be a sub-domain like tag.youragency.com." };
  return {
    ok: true,
    value: {
      enabled: input.enabled === true,
      name,
      product_names: { tag: s(pn.tag) || `${name} Tag`, ai: s(pn.ai) || `${name} AI`, app: s(pn.app) || name },
      logo_url: logo,
      colors: { accent },
      tag_domain: td,
    },
  };
}

/** The brand a workspace's people see: its agency's white-label when switched on, else Sigmere's. */
export function brandFor(agencyWhiteLabel: Partial<WhiteLabel> | null | undefined): WhiteLabel {
  if (!agencyWhiteLabel?.enabled || !agencyWhiteLabel.name) return SIGMERE_BRAND;
  return { ...SIGMERE_BRAND, ...agencyWhiteLabel, product_names: { ...SIGMERE_BRAND.product_names, ...agencyWhiteLabel.product_names }, colors: { ...SIGMERE_BRAND.colors, ...agencyWhiteLabel.colors } } as WhiteLabel;
}

/** The tag snippet: the agency's tag domain only after Sigmere has verified it serves Sigmere's script. */
export function snippetHost(brand: Pick<WhiteLabel, "tag_domain" | "tag_domain_verified">, fallback: string): string {
  return brand.tag_domain && brand.tag_domain_verified ? `https://${brand.tag_domain}` : fallback;
}

/** HNTN's own preset (spec 8.5), ready for the Hinton Ad agency workspace. Off until John switches it on. */
export const HNTN_WHITE_LABEL = {
  enabled: false, name: "Hinton Ad", product_names: { tag: "Hinton Tag", ai: "Hinton AI", app: "Hinton Ad" },
  logo_url: null, colors: { accent: null }, tag_domain: "tag.hintonad.com",
} satisfies Omit<WhiteLabel, "tag_domain_verified">;
