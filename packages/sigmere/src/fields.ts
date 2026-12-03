/**
 * Which form fields Sigmere may read a value from. Shared by the tag (browser) and the server,
 * so the rule is enforced twice. Only name/email/phone/postal code/message/service, and only with
 * consent. Never passwords, card or health fields.
 */
export type SafeField = "name" | "first_name" | "last_name" | "email" | "phone" | "postal_code" | "message" | "service";

const NEVER = /pass(word|wd)?|pwd|card|cc-?(num|number|csc|exp|name)?$|cvv|cvc|csc|iban|account.?num|routing|ssn|\bsin\b|social.?ins|health|medical|diagnos|condition|symptom|medication|allerg|insur|policy.?num|dob|birth|ohip|carte|maladie/i;

/** `descriptor` = name + id + autocomplete + type + placeholder/label text of the field, lowercased. */
export function classifyField(descriptor: string, type = ""): SafeField | null {
  const d = descriptor.toLowerCase();
  const t = type.toLowerCase();
  if (t === "password" || t === "hidden" || t === "file") return null;
  if (NEVER.test(d) || /cc-/.test(d)) return null;
  if (t === "email" || /e-?mail|courriel/.test(d)) return "email";
  if (t === "tel" || /phone|tel\b|mobile|cell|téléphone|telephone/.test(d)) return "phone";
  if (/postal|zip|post.?code|code.?postal/.test(d)) return "postal_code";
  if (/first.?name|given.?name|fname|prénom|prenom/.test(d)) return "first_name";
  if (/last.?name|family.?name|surname|lname|nom.?de.?famille/.test(d)) return "last_name";
  if (/(^|[^a-z])(full.?)?name([^a-z]|$)|\bnom\b/.test(d) && !/user.?name|company|business/.test(d)) return "name";
  if (/message|comment|question|details|inquiry|enquiry|how can we help|notes?\b/.test(d)) return "message";
  if (/service|treatment|reason|interested|subject|type.?of/.test(d)) return "service";
  return null;
}

const MAX_LEN: Record<SafeField, number> = {
  name: 120, first_name: 80, last_name: 80, email: 254, phone: 40, postal_code: 10, message: 1000, service: 120,
};

/** Server-side re-check: drops anything that isn't a known safe field and trims lengths. */
export function sanitiseFields(raw: unknown): Partial<Record<SafeField, string>> {
  const out: Partial<Record<SafeField, string>> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!(k in MAX_LEN) || typeof v !== "string") continue;
    const val = v.trim().slice(0, MAX_LEN[k as SafeField]);
    if (val) out[k as SafeField] = val;
  }
  // A card number never belongs in any field, whatever it was called.
  for (const k of Object.keys(out) as SafeField[]) if (/\b(?:\d[ -]?){13,19}\b/.test(out[k]!) && k !== "phone") delete out[k];
  return out;
}

/** Canadian postal code → FSA (first 3 characters), e.g. "L6J 1A1" → "L6J". */
export function fsaFromPostal(postal: string | undefined | null): string | null {
  if (!postal) return null;
  const m = postal.toUpperCase().replace(/\s+/g, "").match(/^([ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z])(\d[ABCEGHJ-NPRSTV-Z]\d)?$/);
  return m ? m[1]! : null;
}
