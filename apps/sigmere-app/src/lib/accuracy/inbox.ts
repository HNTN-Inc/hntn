import "server-only";
import type { SupabaseClient } from "@/lib/loop/types";
import { parseInboxEmail } from "@hntn/sigmere/accuracy";
export { verifySvix } from "@hntn/sigmere/accuracy";

/** e.g. in.sigmere.com. The MX record for it comes from the Resend dashboard (Receiving → domain). */
export const INBOX_DOMAIN = process.env.SIGMERE_INBOX_DOMAIN || "";
export const inboxAddress = (token: string) => (INBOX_DOMAIN ? `${token}@${INBOX_DOMAIN}` : null);

export function newInboxToken() {
  const a = "abcdefghijkmnpqrstuvwxyz23456789";
  const b = crypto.getRandomValues(new Uint8Array(10));
  return [...b].map((x) => a[x % a.length]).join("");
}

interface Received {
  id: string; to?: string[]; cc?: string[] | null; bcc?: string[] | null; received_for?: string | string[] | null;
  from?: string; subject?: string; text?: string | null; html?: string | null; created_at?: string;
}

/** Every address the email was delivered to. A BCC copy never shows the inbox in "to", only in bcc / received_for. */
export function recipients(m: Pick<Received, "to" | "cc" | "bcc" | "received_for">): string[] {
  const rf = m.received_for == null ? [] : Array.isArray(m.received_for) ? m.received_for : [m.received_for];
  return [...(m.to ?? []), ...(m.cc ?? []), ...(m.bcc ?? []), ...rf].filter((a): a is string => typeof a === "string");
}

/**
 * One inbound email → one ground-truth lead (hashes only). The email itself is never stored; Resend keeps it
 * under its own retention. Mail to an address no site owns is dropped.
 */
export async function receiveInboxEmail(admin: SupabaseClient, emailId: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("RESEND_API_KEY missing");
  const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, { headers: { authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error(`Resend receiving ${res.status}`);
  const m = (await res.json()) as Received;
  const tokens = recipients(m)
    .map((a) => (a.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+/i)?.[0] ?? "").toLowerCase())
    .filter((a) => !INBOX_DOMAIN || a.endsWith(`@${INBOX_DOMAIN.toLowerCase()}`) || a.endsWith(".resend.app"))
    .map((a) => a.split("@")[0]!.replace(/^leads\+/, ""));
  if (!tokens.length) return { ok: false, reason: "not addressed to a lead inbox" };
  const { data: site } = await admin.from("sites").select("id, domain").in("inbox_token", tokens).limit(1).maybeSingle();
  if (!site) return { ok: false, reason: "no site owns this address" };
  const p = await parseInboxEmail({ from: m.from ?? "", to: recipients(m), subject: m.subject ?? "", text: m.text, html: m.html, siteDomain: site.domain as string });
  const at = m.created_at ?? new Date().toISOString();
  if (p.kind === "forwarding_confirmation") {
    await admin.from("sites").update({ inbox_confirm: { ...p.confirm, at }, inbox_last_at: at }).eq("id", site.id);
    return { ok: true, kind: p.kind };
  }
  await admin.from("sites").update({ inbox_last_at: at }).eq("id", site.id);
  if (p.kind === "ignored") return { ok: true, kind: p.kind };
  const { error } = await admin.from("truth_leads").upsert(
    { site_id: site.id, source: "inbox", external_id: m.id, ts: at, kind: null, email_sha256: p.email_sha256, phone_sha256: p.phone_sha256, sg_vid: p.sg_vid },
    { onConflict: "site_id,source,external_id", ignoreDuplicates: true },
  );
  if (error) throw new Error(`truth_leads: ${error.message}`);
  return { ok: true, kind: p.kind };
}
