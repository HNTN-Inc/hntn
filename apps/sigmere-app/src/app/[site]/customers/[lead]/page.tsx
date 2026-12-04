import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, fmtMoney } from "@hntn/sigmere-ui";
import { channelLabel } from "@hntn/sigmere";
import { supabaseServer } from "@hntn/core/supabase/server";
import { siteDetail } from "@/lib/site-detail";
import { PageTitle } from "@/components/report";
import { OutcomeButtons, SpamToggle } from "../client";

export const dynamic = "force-dynamic";

const KINDS: Record<string, string> = { call: "Phone call", form: "Form", booking: "Booking", chat: "Chat", other: "Lead" };
const FIELD_LABELS: Record<string, string> = { name: "Name", email: "Email", phone: "Phone", postal_code: "Postal code", message: "Message", service: "Service" };
const EVENT_WORDS: Record<string, string> = {
  pageview: "Viewed", tel_tap: "Tapped to call", form_start: "Started a form", form_submit: "Sent a form", booking_click: "Clicked to book",
  booking_confirm: "Booked", sms_tap: "Tapped to text", whatsapp_tap: "Tapped WhatsApp", mailto_tap: "Tapped to email", click_outbound: "Left for",
};

export default async function LeadDetail({ params }: { params: Promise<{ site: string; lead: string }> }) {
  const { site: siteId, lead: leadId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(leadId)) notFound();
  const site = await siteDetail(siteId);
  if (!site) notFound();
  const db = await supabaseServer();
  const { data: lead } = await db.from("leads").select("*").eq("id", leadId).eq("site_id", siteId).maybeSingle();
  if (!lead) notFound();

  const visitor = lead.visitor_id as string | null;
  const since = new Date(new Date(lead.ts as string).getTime() - 90 * 86_400_000).toISOString();
  const [{ data: touches }, { data: events }] = visitor
    ? await Promise.all([
        db.from("touches").select("ts, session_id, source:sources(channel, platform, keyword, utm)").eq("site_id", siteId).eq("visitor_id", visitor).gte("ts", since).order("ts"),
        db.from("events").select("ts, type, path, session_id, device, props").eq("site_id", siteId).eq("visitor_id", visitor).gte("ts", since).lte("ts", new Date(new Date(lead.ts as string).getTime() + 3600_000).toISOString())
          .in("type", Object.keys(EVENT_WORDS)).order("ts").limit(200),
      ])
    : [{ data: [] }, { data: [] }];

  // One timeline: each arrival (with its source) followed by what they did.
  type Row = { ts: string; text: string; sub?: string; strong?: boolean };
  const rows: Row[] = [
    ...((touches ?? []) as unknown as { ts: string; source: { channel: string; platform: string | null; keyword: string | null } | null }[]).map((t) => ({
      ts: t.ts, strong: true, text: `Arrived from ${channelLabel(t.source?.channel ?? "direct")}`, sub: [t.source?.platform, t.source?.keyword].filter(Boolean).join(" · ") || undefined,
    })),
    ...((events ?? []) as { ts: string; type: string; path: string | null; device: string | null; props: Record<string, unknown> }[]).map((e) => ({
      ts: e.ts, text: `${EVENT_WORDS[e.type] ?? e.type}${e.type === "click_outbound" ? ` ${String(e.props?.h ?? "")}` : e.path ? ` ${e.path}` : ""}`, sub: e.device ?? undefined, strong: ["tel_tap", "form_submit", "booking_confirm"].includes(e.type),
    })),
  ].sort((a, b) => a.ts.localeCompare(b.ts));
  const visits = new Set(((touches ?? []) as { session_id: string }[]).map((t) => t.session_id)).size;
  const fields = (lead.fields_safe ?? {}) as Record<string, string>;
  const when = (ts: string) => new Date(ts).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: site.timezone });

  return (
    <>
      <Link href={`/${siteId}/customers`} className="inline-flex min-h-11 items-center text-sm text-sg-ink-2 underline-offset-4 hover:underline">← All customers</Link>
      <PageTitle title={`${KINDS[lead.kind as string] ?? "Lead"} · ${when(lead.ts as string)}`} sub={lead.is_spam ? `Spam (${lead.spam_reason ?? "marked"})` : lead.dedupe_of ? "Duplicate of an earlier lead (not counted twice)" : undefined} />
      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <div className="flex flex-col gap-4">
          <Card title="What happened?">
            <OutcomeButtons siteId={siteId} leadId={leadId} status={lead.status as string} valueCents={lead.value_cents as number | null} />
            {lead.status === "won" && lead.value_cents != null && <p className="text-sm">Won {fmtMoney(lead.value_cents as number, site.currency)} · real</p>}
            <div className="mt-2 border-t border-sg-line-soft pt-2"><SpamToggle siteId={siteId} leadId={leadId} spam={lead.is_spam as boolean} /></div>
            <p className="mt-2 text-xs text-sg-muted">Replying to leads happens in your phone, inbox or CRM. Sigmere only records what happened.</p>
          </Card>
          <Card title="What they sent" source="Safe fields only">
            {Object.keys(fields).length ? (
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                {Object.entries(fields).map(([k, v]) => (
                  <div key={k} className="contents"><dt className="text-sg-muted">{FIELD_LABELS[k] ?? k}</dt><dd className="break-words">{v}</dd></div>
                ))}
              </dl>
            ) : (
              <p className="text-sm text-sg-ink-2">{lead.kind === "call" ? "A phone tap has no form answers. The call itself happens on your phone." : "No answers kept: the visitor declined cookies, or the form had no safe fields."}</p>
            )}
            {lead.fsa && <p className="mt-2 text-sm text-sg-ink-2">Area: {lead.fsa as string}</p>}
          </Card>
        </div>
        <Card title="Their journey" source={visitor ? `${visits} visit${visits === 1 ? "" : "s"} · last 90 days` : undefined}>
          {rows.length ? (
            <ol className="relative flex flex-col gap-3 border-l border-sg-line pl-4">
              {rows.map((r, i) => (
                <li key={i} className="text-sm">
                  <span aria-hidden className={`absolute -left-[5px] mt-1.5 size-2.5 rounded-full ${r.strong ? "bg-sg-signal" : "bg-sg-line"}`} />
                  <span className="text-sg-muted">{when(r.ts)}</span> · <span className={r.strong ? "font-medium" : ""}>{r.text}</span>
                  {r.sub && <span className="text-sg-muted"> · {r.sub}</span>}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-sg-ink-2">No journey recorded (consent declined, or the lead was added outside the site).</p>
          )}
        </Card>
      </div>
    </>
  );
}
