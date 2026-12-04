import "server-only";
import type { SupabaseClient } from "./types";
import { channelLabel } from "@hntn/sigmere";
import { askDue, askEmail, newAskToken } from "@hntn/sigmere/outcomes";

const APP = process.env.NEXT_PUBLIC_APP_URL ?? "https://app.sigmere.com";

export async function sendEmail(to: string, m: { subject: string; html: string; text: string }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("RESEND_API_KEY missing");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ from: process.env.SIGMERE_EMAIL_FROM || "Sigmere <outcomes@sigmere.com>", to: [to], subject: m.subject, html: m.html, text: m.text }),
  });
  if (!res.ok) throw new Error(`email failed (${res.status})`);
}

/** Owners of the site's workspace (their sign-in emails). */
export async function ownerEmails(admin: SupabaseClient, workspaceId: string) {
  const { data: members } = await admin.from("members").select("user_id").eq("workspace_id", workspaceId).eq("role", "owner");
  const out: string[] = [];
  for (const m of members ?? []) {
    const { data } = await admin.auth.admin.getUserById(m.user_id as string);
    if (data.user?.email) out.push(data.user.email);
  }
  return out;
}

/**
 * One-tap questions for sites with no CRM connected and owner emails turned on.
 * Leads still "new" get asked at 1, 3 and 14 days; after 21 days they become "unknown" (never guessed).
 * At most 20 emails per site per run.
 */
export async function runOwnerAsks(admin: SupabaseClient, now = new Date()) {
  if (!process.env.RESEND_API_KEY) return { sent: 0, gaveUp: 0, skipped: "RESEND_API_KEY missing" };
  const { data: sites } = await admin.from("sites").select("id, workspace_id, domain, timezone, business_profile").eq("outcome_emails", true);
  let sent = 0, gaveUp = 0;
  for (const site of sites ?? []) {
    const { count: crm } = await admin.from("connections").select("id", { count: "exact", head: true }).eq("site_id", site.id).eq("provider", "ghl").eq("status", "active");
    if (crm) continue;
    const to = await ownerEmails(admin, site.workspace_id as string);
    if (!to.length) continue;
    const { data: leads } = await admin.from("leads")
      .select("id, ts, kind, fields_safe, status, last_touch_id, outcome_asks(asks, answered_at, given_up_at)")
      .eq("site_id", site.id).eq("status", "new").eq("is_test", false).eq("is_spam", false).is("dedupe_of", null)
      .gte("ts", new Date(now.getTime() - 30 * 86_400_000).toISOString()).limit(200);
    let perSite = 0;
    for (const l of leads ?? []) {
      const ask = (l.outcome_asks as unknown as { asks: number; answered_at: string | null; given_up_at: string | null }[] | null)?.[0];
      if (ask?.answered_at || ask?.given_up_at) continue;
      const due = askDue(l.ts as string, ask?.asks ?? 0, now);
      if (due === "give_up") {
        await admin.from("leads").update({ status: "unknown" }).eq("id", l.id).eq("status", "new");
        await admin.from("outcome_asks").update({ given_up_at: now.toISOString() }).eq("lead_id", l.id);
        gaveUp++;
        continue;
      }
      if (due !== "ask" || perSite >= 20) continue;
      let channel = "your website";
      if (l.last_touch_id) {
        const { data: t } = await admin.from("touches").select("sources(channel)").eq("id", l.last_touch_id).maybeSingle();
        const ch = (t?.sources as unknown as { channel?: string } | null)?.channel;
        if (ch) channel = channelLabel(ch);
      }
      const { token, hash } = await newAskToken();
      await admin.from("outcome_asks").upsert({ site_id: site.id, lead_id: l.id, token_sha256: hash, sent_to: to.join(","), asks: (ask?.asks ?? 0) + 1, last_sent_at: now.toISOString() }, { onConflict: "lead_id" });
      const name = (site.business_profile as { name?: { value?: string } })?.name?.value ?? (site.domain as string);
      const who = ((l.fields_safe ?? {}) as Record<string, string>).name ?? null;
      const m = askEmail({ business: name, who, channel, kind: l.kind as string, ts: l.ts as string, timezone: (site.timezone as string) ?? "America/Toronto", link: `${APP}/o/${token}`, asks: ask?.asks ?? 0 });
      for (const addr of to) await sendEmail(addr, m);
      perSite++;
      sent++;
    }
  }
  return { sent, gaveUp };
}
