import { notFound } from "next/navigation";
import { supabaseServer } from "@hntn/core/supabase/server";
import { Card, StatusDot } from "@hntn/sigmere-ui";
import { mySites } from "@/lib/sites";
import { CopySnippet, AutoRefresh } from "./client";

export const dynamic = "force-dynamic";

const CHANNEL: Record<string, string> = {
  google_ads: "Google Ads", google_organic: "Google search", google_maps: "Google Maps", meta_paid: "Meta ads",
  meta_organic: "Facebook/Instagram", bing_ads: "Microsoft Ads", bing_organic: "Bing search", tiktok: "TikTok",
  linkedin: "LinkedIn", ai_assistant: "AI assistant", email: "Email", referral: "Referral", direct: "Direct", other: "Other",
};
const EVENT: Record<string, string> = {
  pageview: "Page view", scroll: "Scrolled", click_outbound: "Left the site", tel_tap: "Tapped to call", mailto_tap: "Tapped email",
  sms_tap: "Tapped text", whatsapp_tap: "Tapped WhatsApp", form_start: "Started a form", form_field_exit: "Left a form",
  form_submit: "Sent a form", booking_click: "Clicked book", booking_confirm: "Booked", rage_click: "Rage click",
  dead_click: "Dead click", js_error: "Page error", web_vital: "Speed measured", heartbeat: "Still on page", custom: "Custom event",
};
const time = (ts: string) => new Date(ts).toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit", second: "2-digit" });

/** Install the tag and watch it work: the one line to paste, status, and the live feed. */
export default async function InstallPage({ params }: { params: Promise<{ site: string }> }) {
  const { site: siteId } = await params;
  const site = (await mySites()).find((s) => s.id === siteId);
  if (!site) notFound();
  const tagBase = process.env.NEXT_PUBLIC_TAG_URL ?? "https://tag.sigmere.com";
  const snippet = `<script async src="${tagBase}/s/${site.site_key}.js"></script>`;

  const db = await supabaseServer();
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const [{ data: events }, { data: leads }] = await Promise.all([
    db.from("events").select("id, ts, type, path, session_id, device, props").eq("site_id", siteId).gte("ts", since).neq("type", "heartbeat").order("ts", { ascending: false }).limit(40),
    db.from("leads").select("id, ts, kind, is_spam, spam_reason, is_test, dedupe_of, session_id").eq("site_id", siteId).gte("ts", since).order("ts", { ascending: false }).limit(20),
  ]);
  const sessionIds = [...new Set([...(events ?? []), ...(leads ?? [])].map((r) => r.session_id).filter(Boolean))] as string[];
  const { data: sessions } = sessionIds.length
    ? await db.from("sessions").select("id, source_id, sources(channel, confidence)").eq("site_id", siteId).in("id", sessionIds)
    : { data: [] };
  const sourceOf = new Map(
    (sessions ?? []).map((s) => {
      const src = (Array.isArray(s.sources) ? s.sources[0] : s.sources) as { channel: string; confidence: string } | null;
      return [s.id as string, src ? `${CHANNEL[src.channel] ?? src.channel}${src.confidence === "probable" ? " (probably)" : src.confidence === "unknown" ? " (unknown)" : ""}` : "—"];
    }),
  );
  const live = site.status === "live";

  return (
    <>
      {!live && <AutoRefresh seconds={10} />}
      <h1 className="text-[40px] font-semibold leading-tight">Install the tag</h1>
      <div className="mt-2"><StatusDot tone={live ? "ok" : site.status === "silent" ? "bad" : "off"} label={live ? `Tag live · last seen ${site.last_heartbeat_at ? time(site.last_heartbeat_at) : "—"}` : site.status === "silent" ? "Tag silent for 24 h" : "Waiting for your tag"} /></div>

      <Card className="mt-6 max-w-3xl" title="Paste this once, in the <head> of every page">
        <CopySnippet snippet={snippet} />
        <p className="mt-3 text-sm text-sg-ink-2">
          WordPress: Appearance → Theme File Editor → header.php, or any “header scripts” plugin. Wix: Settings → Custom code. Squarespace: Settings → Code injection. GoHighLevel funnels: Settings → Tracking code (head).
          Add <code>?sg_test=1</code> to a page address to mark your own test leads.
        </p>
      </Card>

      <div className="mt-8 grid max-w-5xl gap-6 lg:grid-cols-2">
        <Card title="Leads (last 24 h)">
          {(leads ?? []).length === 0 ? (
            <p className="text-sg-ink-2">— No leads yet. A phone tap, form or booking shows here within a minute.</p>
          ) : (
            <ul className="divide-y divide-sg-line-soft">
              {(leads ?? []).map((l) => (
                <li key={l.id} className="flex flex-wrap items-baseline gap-x-3 py-2 text-sm">
                  <span className="tabular-nums text-sg-muted">{time(l.ts)}</span>
                  <span className="font-medium capitalize">{l.kind}</span>
                  <span className="text-sg-ink-2">{sourceOf.get(l.session_id ?? "") ?? "—"}</span>
                  {l.is_test && <span className="rounded bg-sg-line-soft px-1.5 text-xs">test</span>}
                  {l.is_spam && <span className="rounded bg-sg-line-soft px-1.5 text-xs">spam: {l.spam_reason}</span>}
                  {l.dedupe_of && <span className="rounded bg-sg-line-soft px-1.5 text-xs">duplicate</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Live activity (last 24 h)">
          {(events ?? []).length === 0 ? (
            <p className="text-sg-ink-2">— Nothing yet. Open your website in another tab; your visit shows here.</p>
          ) : (
            <ul className="divide-y divide-sg-line-soft">
              {(events ?? []).map((e) => (
                <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 py-2 text-sm">
                  <span className="tabular-nums text-sg-muted">{time(e.ts)}</span>
                  <span className="font-medium">{EVENT[e.type] ?? e.type}</span>
                  <span className="truncate text-sg-ink-2">{e.path ?? ""}</span>
                  <span className="ml-auto text-sg-muted">{sourceOf.get(e.session_id) ?? "—"}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
