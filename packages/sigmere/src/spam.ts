/**
 * Spam check for form leads (spec §5): honeypot, timing, disposable email, gibberish, known spam patterns.
 * Repeated submissions are checked in the database (they need history).
 */
import type { SafeField } from "./fields.ts";

const DISPOSABLE = new Set([
  "mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com", "temp-mail.org", "yopmail.com", "trashmail.com",
  "sharklasers.com", "getnada.com", "dispostable.com", "maildrop.cc", "throwawaymail.com", "fakeinbox.com", "mintemail.com",
  "mohmal.com", "emailondeck.com", "tempail.com", "burnermail.io", "mailnesia.com", "spamgourmet.com", "moakt.com",
]);

const SPAM_PATTERNS =
  /\b(seo (services|agency|expert)|backlinks?|guest post|rank (your|on) (google|first page)|crypto|bitcoin|forex|casino|viagra|cialis|loan offer|web ?design (services|agency) for you|increase (your )?traffic|virtual assistant services|whatsapp me at|dear (sir|madam|business owner))\b/i;

export interface SpamInput {
  fields: Partial<Record<SafeField, string>>;
  honeypotFilled?: boolean;
  /** ms from first interaction with the form (or page load) to submit. */
  fillMs?: number;
}

function gibberish(s: string): boolean {
  const t = s.replace(/[^a-zA-Z]/g, "");
  if (t.length < 6) return false;
  if (!/[aeiouyAEIOUY]/.test(t)) return true;
  if (/[bcdfghjklmnpqrstvwxz]{6,}/i.test(t)) return true;
  // rAnDoM cAsE strings like "HjKwPqLzRt"
  const flips = [...t].filter((c, i) => i > 0 && (c === c.toUpperCase()) !== (t[i - 1] === t[i - 1]!.toUpperCase())).length;
  return t.length >= 8 && flips / t.length > 0.6;
}

export function spamReason(input: SpamInput): string | null {
  const f = input.fields;
  if (input.honeypotFilled) return "honeypot";
  if (typeof input.fillMs === "number" && input.fillMs >= 0 && input.fillMs < 2500) return "too_fast";
  const email = f.email?.toLowerCase();
  if (email) {
    const domain = email.split("@")[1] ?? "";
    if (DISPOSABLE.has(domain)) return "disposable_email";
  }
  const name = f.name ?? [f.first_name, f.last_name].filter(Boolean).join(" ");
  if (name && (/https?:\/\/|www\./i.test(name) || gibberish(name))) return "gibberish_name";
  const text = [f.message, f.service, name].filter(Boolean).join(" ");
  if (SPAM_PATTERNS.test(text)) return "spam_pattern";
  if (f.message && (f.message.match(/https?:\/\//g) ?? []).length >= 3) return "many_links";
  if (f.message && /[Ѐ-ӿ]{8,}/.test(f.message) ) return "spam_pattern";
  return null;
}
