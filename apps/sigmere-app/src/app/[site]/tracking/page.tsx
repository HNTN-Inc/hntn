import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, StatusDot } from "@hntn/sigmere-ui";
import { supabaseServer } from "@hntn/core/supabase/server";
import { siteDetail } from "@/lib/site-detail";
import { latestChecks } from "@/lib/report";
import { Empty, Locked, PageTitle, SEVERITY_LABEL, Table, Td } from "@/components/report";
import { TrackingActions } from "./client";
import { AccuracyCard, MissedLog, type MissedRow } from "./accuracy";
import type { Scorecard } from "@hntn/sigmere/accuracy";

export const dynamic = "force-dynamic";

const TAG_NAMES: Record<string, string> = {
  ga4: "Google Analytics 4", google_ads: "Google Ads", gtm: "Google Tag Manager", meta_pixel: "Meta pixel", sigmere: "Sigmere",
  hinton_tag: "Hinton tag", ghl: "GoHighLevel", tiktok: "TikTok pixel", linkedin: "LinkedIn Insight", clarity: "Microsoft Clarity",
};

interface LoopHealthData {
  leads: number; with_click: number; matchable: number; sent: number; failed: number; queued: number;
  by_match: Record<string, number>; median_minutes: number | null; late: number;
  rejections: { error: string | null; n: number }[]; last_sent_at: string | null;
}
const pctOf = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

function LoopHealth({ h, siteId, uploadsOn }: { h: LoopHealthData; siteId: string; uploadsOn: boolean }) {
  const tried = h.sent + h.failed;
  const rows: [string, string, string, boolean][] = [
    ["Leads Google can match", pctOf(h.matchable, h.leads), `${h.matchable} of ${h.leads} real leads have an ad click id or a (consented) email/phone. ${h.with_click} came from an ad click.`, h.leads >= 5 && h.matchable / h.leads < 0.6],
    ["Uploads accepted", pctOf(h.sent, tried), tried ? `${h.sent} sent, ${h.failed} rejected${h.queued ? `, ${h.queued} waiting` : ""}.` : "Nothing sent yet.", tried > 0 && h.failed / tried > 0.1],
    ["Outcome → Google", h.median_minutes == null ? "—" : `${h.median_minutes} min`, h.median_minutes == null ? "Shows after the first upload." : `Typical time from lead/booked/won to Google. Goal: under 60 min.${h.late ? ` ${h.late} took longer.` : ""}`, (h.median_minutes ?? 0) > 60],
  ];
  return (
    <Card title="Results back to Google (loop health)" source={`Last 30 days${h.last_sent_at ? ` · last sent ${new Date(h.last_sent_at).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}`}>
      {!uploadsOn && <p className="mb-3 text-sm text-sg-leak-text">Sending is off. <Link className="underline" href={`/${siteId}/connections`}>Approve it in Connections</Link>.</p>}
      <dl className="flex flex-col gap-3">
        {rows.map(([k, v, note, bad]) => (
          <div key={k}>
            <dt className="text-sm text-sg-muted">{k}</dt>
            <dd><span className={`font-display text-2xl font-semibold ${bad ? "text-sg-leak-text" : ""}`}>{v}</span><span className="block text-xs text-sg-ink-2">{note}</span></dd>
          </div>
        ))}
      </dl>
      {h.rejections.length > 0 && (
        <div className="mt-3 border-t border-sg-line-soft pt-3">
          <p className="text-sm font-medium">Rejected by Google</p>
          <ul className="mt-1 text-sm text-sg-ink-2">{h.rejections.map((r, i) => <li key={i}>{r.n}× {r.error ?? "Unknown reason"}</li>)}</ul>
        </div>
      )}
    </Card>
  );
}

export default async function TrackingPage({ params }: { params: Promise<{ site: string }> }) {
  const { site: siteId } = await params;
  const site = await siteDetail(siteId);
  if (!site) notFound();
  const db = await supabaseServer();
  const [checks, { data: activity }, { data: testLeads }, { data: health }, { data: gads }, { data: acc }, { data: missed }, { data: canEdit }, { data: st }] = await Promise.all([
    latestChecks(siteId, 10),
    db.rpc("tag_activity", { p_site: siteId }),
    db.from("leads").select("ts").eq("site_id", siteId).eq("is_test", true).order("ts", { ascending: false }).limit(1),
    db.rpc("loop_health", { p_site: siteId, p_days: 30 }),
    db.from("connections").select("status, config").eq("site_id", siteId).eq("provider", "google_ads").maybeSingle(),
    db.from("accuracy_days").select("day, metrics").eq("site_id", siteId).order("day", { ascending: false }).limit(1).maybeSingle(),
    db.from("missed_leads").select("id, ts, cause, status, note, truth_leads(source)").eq("site_id", siteId).gte("ts", new Date(Date.now() - 30 * 86_400_000).toISOString()).order("ts", { ascending: false }).limit(50),
    db.rpc("can_edit", { ws: site.workspace_id }),
    db.from("sites").select("accuracy_state").eq("id", siteId).single(),
  ]);
  const missedRows: MissedRow[] = (missed ?? []).map((m) => ({ id: m.id as string, ts: m.ts as string, cause: m.cause as string, status: m.status as string, note: m.note as string | null, source: (m.truth_leads as unknown as { source: string } | null)?.source ?? "" }));
  const h = health as LoopHealthData | null;
  const uploadsOn = !!(gads?.config as { uploads_enabled?: boolean } | undefined)?.uploads_enabled;
  const check = checks[0];
  const items = check?.results.items ?? [];
  const order = (ok: boolean | null) => (ok === false ? 0 : ok === null ? 2 : 1);
  const days = (activity ?? []) as { day: string; events: number; sessions: number }[];
  const fmtDay = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" });
  const tone = site.status === "live" ? "ok" : site.status === "silent" ? "bad" : "off";

  return (
    <>
      <PageTitle title="Tracking" sub="Is every lead being counted? Sigmere checks your site and its own tag." />
      <div id="accuracy" className="mb-4 grid scroll-mt-4 gap-4 lg:grid-cols-[1.4fr_1fr]">
        <AccuracyCard state={(st?.accuracy_state as "checking" | "accurate" | "degraded") ?? "checking"} card={(acc?.metrics as Scorecard | undefined) ?? null} day={(acc?.day as string | undefined) ?? null} timezone={site.timezone} />
        <MissedLog rows={missedRows} timezone={site.timezone} canEdit={!!canEdit} />
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <Card title="Tracking score" source={check ? `Checked ${new Date(check.run_at).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: site.timezone })}` : "Not checked yet"}>
          <div className="flex items-baseline gap-2">
            <span className="font-display text-[56px] font-semibold leading-none">{check?.score ?? "—"}</span>
            {check && <span className="text-sg-muted">/ 100</span>}
          </div>
          <p className="mt-1 text-xs text-sg-muted">{check ? "Only checks that could run count toward the score." : "Run a check to get your score."}</p>
          {checks.length > 1 && (
            <p className="mt-2 text-sm text-sg-ink-2">
              History: {checks.slice(0, 6).reverse().map((c) => c.score ?? "—").join(" → ")}
            </p>
          )}
          <div className="mt-3"><StatusDot tone={tone} label={site.status === "live" ? "Tag live" : site.status === "silent" ? "Tag silent for 24 h+" : "Waiting for your tag"} /></div>
          <div className="mt-4"><TrackingActions siteId={siteId} hasCheck={!!check} /></div>
          {testLeads?.[0] && <p className="text-xs text-sg-muted">Last test lead: {new Date(testLeads[0].ts as string).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: site.timezone })}</p>}
        </Card>

        <Card title="Checks">
          {items.length === 0 ? (
            <Empty title="No check yet">Run a check: Sigmere reads up to 16 pages of {site.domain} (read-only) and compares them with what the tag has seen.</Empty>
          ) : (
            <ul className="flex flex-col divide-y divide-sg-line-soft">
              {[...items].sort((a, b) => order(a.ok) - order(b.ok)).map((i) => (
                <li key={i.code} className="py-3">
                  <div className="flex items-start gap-3">
                    <span aria-hidden className={`mt-1 inline-flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${i.ok === true ? "bg-sg-signal-tint text-sg-signal-deep" : i.ok === false ? "bg-sg-leak-tint text-sg-leak-text" : "bg-sg-line-soft text-sg-muted"}`}>
                      {i.ok === true ? "✓" : i.ok === false ? "!" : "–"}
                    </span>
                    <div className="min-w-0">
                      <p className="font-medium">
                        {i.label}
                        <span className="sr-only">: {i.ok === true ? "passed" : i.ok === false ? "problem" : "not checked yet"}</span>
                        {i.ok === false && i.severity && <span className="ml-2 text-xs font-normal text-sg-leak-text">{SEVERITY_LABEL[i.severity]}</span>}
                      </p>
                      <p className="text-sm text-sg-ink-2">{i.detail}</p>
                      {i.ok === false && i.fix && <p className="mt-1 text-sm"><span className="font-medium">Fix: </span>{i.fix}</p>}
                      {i.ok === null && i.unlock && <p className="mt-1 text-xs text-sg-muted">Unlocks with: {i.unlock}</p>}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Tags found on your site" source={check ? `${check.results.pages?.length ?? 0} pages read` : undefined}>
          {check?.results.tags?.length ? (
            <Table head={["Tag", "ID", "Pages", "Loads per page"]} caption="Tags found">
              {check.results.tags.map((t) => (
                <tr key={`${t.kind}${t.id}`}>
                  <Td first>{TAG_NAMES[t.kind] ?? t.kind}</Td>
                  <Td first className="text-right font-mono text-xs">{t.id ?? "—"}</Td>
                  <Td>{t.pages}</Td>
                  <Td className={t.max_per_page > 1 ? "text-sg-leak-text" : ""}>{t.max_per_page}</Td>
                </tr>
              ))}
            </Table>
          ) : (
            <p className="text-sm text-sg-ink-2">{check ? "No marketing tags found in your pages' code. Tags added through Tag Manager only show up in the full browser check." : "Run a check to list them."}</p>
          )}
        </Card>
        <Card title="Tag activity" source="Last 14 days · Sigmere tag">
          {days.some((d) => d.events > 0) ? (
            <Table head={["Day", "Visits", "Events"]} caption="Tag activity by day">
              {days.map((d) => (
                <tr key={d.day}><Td first>{fmtDay(d.day)}</Td><Td>{d.sessions}</Td><Td className={d.events === 0 ? "text-sg-leak-text" : ""}>{d.events}</Td></tr>
              ))}
            </Table>
          ) : (
            <Empty title="Nothing received yet" action={{ href: `/${siteId}/install`, label: "Install the tag" }} />
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {gads?.status === "active" && h ? <LoopHealth h={h} siteId={siteId} uploadsOn={uploadsOn} /> : (
          <Locked title="Results back to Google (loop health)" unlock="Connect Google Ads (Settings → Connections) to send booked jobs back to Google and see the match rate here." />
        )}
        <Locked title="Full browser check (phone + computer)" unlock="Conversion tags that never fire, broken forms, what's above the fold on a phone, and tags slowing the page. Needs the headless checker service (CHECKER_SERVICE_URL)." />
      </div>
      <p className="mt-4 text-xs text-sg-muted">
        The check reads your public pages only and changes nothing. <Link className="underline" href={`/${siteId}/install`}>Tag install guide</Link>
      </p>
    </>
  );
}
