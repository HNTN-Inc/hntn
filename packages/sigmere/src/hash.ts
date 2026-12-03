/**
 * Normalise + SHA-256, the way Google Ads enhanced conversions and Meta CAPI expect.
 * Uses Web Crypto so it runs on Node and the Edge.
 */
export function normaliseEmail(email: string): string | null {
  const e = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return null;
  const [local, domain] = e.split("@") as [string, string];
  // Google: remove dots from the local part of gmail/googlemail addresses.
  if (domain === "gmail.com" || domain === "googlemail.com") return `${local.replace(/\./g, "").replace(/\+.*$/, "")}@${domain}`;
  return e;
}

/** E.164. North American 10-digit numbers get +1. Returns null if it can't be a phone number. */
export function normalisePhone(phone: string, defaultCountry: "CA" | "US" = "CA"): string | null {
  const hasPlus = phone.trim().startsWith("+");
  const digits = phone.replace(/\D/g, "");
  if (hasPlus) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.length === 10 && (defaultCountry === "CA" || defaultCountry === "US")) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

export async function sha256Hex(value: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function identityHashes(fields: { email?: string; phone?: string }) {
  const email = fields.email ? normaliseEmail(fields.email) : null;
  const phone = fields.phone ? normalisePhone(fields.phone) : null;
  return {
    email_sha256: email ? await sha256Hex(email) : null,
    phone_sha256: phone ? await sha256Hex(phone) : null,
  };
}
