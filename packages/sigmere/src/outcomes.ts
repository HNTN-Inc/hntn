/**
 * Outcomes in (spec 7.5), data only: GoHighLevel opportunities → lead outcomes, and the one-tap question
 * to the owner when there is no CRM. Nothing here messages the lead; the owner gets one short email.
 */
import { normaliseEmail, normalisePhone, sha256Hex } from "./hash.ts";

// ---------------------------------------------------------------------------
// GoHighLevel (LeadConnector API v2, Private Integration token per location)
// ---------------------------------------------------------------------------
export const GHL_BASE = "https://services.leadconnectorhq.com";
export const GHL_VERSION = "2021-07-28";

export interface GhlOpportunity {
  id: string;
  name?: string;
  status?: string; // open | won | lost | abandoned
  monetaryValue?: number | null;
  pipelineId?: string;
  pipelineStageId?: string;
  contactId?: string;
  createdAt?: string;
  updatedAt?: string;
  lastStatusChangeAt?: string;
  lastStageChangeAt?: string;
  contact?: { id?: string; email?: string | null; phone?: string | null };
}
export interface GhlContact {
  id: string;
  email?: string | null;
  phone?: string | null;
  customFields?: { id: string; value?: unknown; field_value?: unknown }[];
}

export async function ghlGet<T>(token: string, path: string, q: Record<string, string | number | undefined> = {}): Promise<T> {
  const qs = new URLSearchParams(Object.entries(q).filter(([, v]) => v != null && v !== "").map(([k, v]) => [k, String(v)]));
  const res = await fetch(`${GHL_BASE}${path}${qs.size ? `?${qs}` : ""}`, {
    headers: { authorization: `Bearer ${token}`, version: GHL_VERSION, accept: "application/json" },
  });
  if (!res.ok) {
    const msg = res.status === 401 || res.status === 403 ? "GoHighLevel refused the token. Check it has Opportunities and Contacts read access." : `GoHighLevel request failed (${res.status})`;
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export async function ghlPost<T>(token: string, path: string, body: unknown): Promise<T> {
  const res = await fetch(`${GHL_BASE}${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, version: GHL_VERSION, accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const msg = res.status === 401 || res.status === 403 ? "GoHighLevel refused the token. Check it has Contacts read access." : `GoHighLevel request failed (${res.status})`;
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export type CrmStage = "booked" | "won" | "lost";
const BOOKED_WORDS = /\b(book|booked|appointment|appt|schedul|consult|estimate|quote sent|visit|showed|attended|in progress|job)/i;
const LOST_WORDS = /\b(lost|not a fit|no show|cancel|dead|junk|spam|unqualified|disqualified)/i;

/** What an opportunity says happened. Status wins over stage names. Null = still open, nothing known. */
export function ghlOutcome(o: GhlOpportunity, stageName: string | null): { stage: CrmStage; value_cents: number | null } | null {
  const st = (o.status ?? "").toLowerCase();
  const cents = o.monetaryValue != null && Number(o.monetaryValue) > 0 ? Math.round(Number(o.monetaryValue) * 100) : null;
  if (st === "won") return { stage: "won", value_cents: cents };
  if (st === "lost" || st === "abandoned") return { stage: "lost", value_cents: null };
  if (stageName && LOST_WORDS.test(stageName)) return { stage: "lost", value_cents: null };
  if (stageName && BOOKED_WORDS.test(stageName)) return { stage: "booked", value_cents: null };
  return null;
}

/** sg_vid from a contact's custom fields, given the id of the field whose key or name mentions sg_vid. */
export function sgVidFrom(contact: GhlContact, sgVidFieldIds: Set<string>): string | null {
  for (const f of contact.customFields ?? []) {
    if (!sgVidFieldIds.has(f.id)) continue;
    const v = f.value ?? f.field_value;
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

export async function contactHashes(c: { email?: string | null; phone?: string | null }) {
  const e = c.email ? normaliseEmail(c.email) : null;
  const p = c.phone ? normalisePhone(c.phone) : null;
  return { email_sha256: e ? await sha256Hex(e) : null, phone_sha256: p ? await sha256Hex(p) : null };
}

// ---------------------------------------------------------------------------
// One-tap owner question
// ---------------------------------------------------------------------------
/** Ask at 1, 3 and 14 days after the lead. After 21 days unanswered, the outcome becomes "unknown" (never guessed). */
export const ASK_DAYS = [1, 3, 14] as const;
export const GIVE_UP_DAYS = 21;

export function askDue(leadTs: string, asks: number, now: Date): "ask" | "give_up" | null {
  const age = (now.getTime() - Date.parse(leadTs)) / 86_400_000;
  if (asks < ASK_DAYS.length && age >= ASK_DAYS[asks]!) return "ask";
  if (asks >= ASK_DAYS.length && age >= GIVE_UP_DAYS) return "give_up";
  return null;
}

export const ANSWERS = { booked: "Booked", won: "Won", not_a_fit: "Not a fit" } as const;
export type Answer = keyof typeof ANSWERS;

const KIND_WORD: Record<string, string> = { call: "called", form: "sent a form", booking: "booked online", chat: "messaged", other: "got in touch" };

export function askEmail(p: { business: string; who: string | null; channel: string; kind: string; ts: string; timezone: string; link: string; asks: number }) {
  const day = new Date(p.ts).toLocaleDateString("en-CA", { weekday: "short", timeZone: p.timezone });
  const who = p.who?.split(/\s+/)[0] || "A lead";
  const subject = `Did ${who} (${p.channel}, ${day}) book?`;
  const again = p.asks > 0 ? " (asking once more so your numbers stay real)" : "";
  const text = [
    `${who} ${KIND_WORD[p.kind] ?? "got in touch"} on ${day} from ${p.channel}.`,
    `What happened?${again}`,
    ``,
    `1 Booked · 2 Won ($) · 3 Not a fit`,
    `Answer in one tap: ${p.link}`,
    ``,
    `Sigmere for ${p.business}. Answers only update your own numbers and the results sent to your ad accounts.`,
  ].join("\n");
  const btn = (a: Answer, label: string) =>
    `<a href="${p.link}?a=${a}" style="display:inline-block;margin:0 8px 8px 0;padding:10px 16px;border-radius:10px;background:#0f172a;color:#fff;text-decoration:none;font:600 15px system-ui">${label}</a>`;
  const html = `<div style="font:15px/1.5 system-ui;color:#0f172a;max-width:520px">
<p>${escapeHtml(who)} ${KIND_WORD[p.kind] ?? "got in touch"} on ${day} from ${escapeHtml(p.channel)}. What happened?${again}</p>
<p>${btn("booked", "1 Booked")}${btn("won", "2 Won ($)")}${btn("not_a_fit", "3 Not a fit")}</p>
<p style="color:#64748b;font-size:13px">Sigmere for ${escapeHtml(p.business)}. Answers only update your own numbers and the results sent to your ad accounts.</p></div>`;
  return { subject, text, html };
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Random URL-safe token and its SHA-256 (only the hash is stored). */
export async function newAskToken(): Promise<{ token: string; hash: string }> {
  const b = crypto.getRandomValues(new Uint8Array(24));
  const token = btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return { token, hash: await sha256Hex(token) };
}
