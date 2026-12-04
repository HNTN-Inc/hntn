import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, fmtMoney } from "@hntn/sigmere-ui";
import { rankFixes, withFilters } from "@hntn/sigmere";
import { supabaseServer } from "@hntn/core/supabase/server";
import { siteDetail } from "@/lib/site-detail";
import { needsYou } from "@/lib/report";
import { tabOf } from "@/lib/nav";
import { pageFilters } from "@/lib/filters";
import { journeyData, REASON_ACTION } from "@/lib/journey";
import { Empty, SEVERITY_LABEL } from "@/components/report";
import { PageHeader } from "@/components/PageHeader";

export const dynamic = "force-dynamic";

const ACTOR: Record<string, string> = { user: "by you", autopilot: "Autopilot", sigmere_ai: "Sigmere AI" };
const when = (iso: string, tz: string) => new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric", timeZone: tz });
const days = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));

/**
 * Fix list = Needs you + Leaks + Fixes + AI changes, in one place.
 * To do: alerts and tracking-check problems today; drop-offs join (ranked by $) with the Journey Map.
 * Live fixes: what's on the site now, with its result. History: every change, with who and when.
 */
export default async function FixListPage({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { site: siteId } = await params;
  const sp = await searchParams;
  const site = await siteDetail(siteId);
  if (!site) notFound();
  const tab = tabOf("fix-list", sp.tab);
  const db = await supabaseServer();
  const [needs, jm, { data: fixes }, { data: changes }, { data: recs }] = await Promise.all([
    needsYou(siteId),
    // drop-offs priced over the last 30 days (the fix list isn't filtered: it's everything that needs you)
    journeyData(site, pageFilters({}).range, {}, "visited").catch((e) => { console.error("fix-list journey", e); return null; }),
    db.from("fixes").select("id, kind, title, status, live_at, approved_by, config").eq("site_id", siteId).in("status", ["live", "paused", "preview"]).order("live_at", { ascending: false, nullsFirst: false }),
    tab === "history"
      ? db.from("changes").select("id, actor, kind, summary, created_at, undone_at").eq("site_id", siteId).order("created_at", { ascending: false }).limit(100)
      : Promise.resolve({ data: [] }),
    db.from("recommendations").select("id, kind, title, why, impact, status, snooze_until, created_at").eq("site_id", siteId).in("status", ["open", "snoozed", "approved"]).order("created_at", { ascending: false }).limit(50),
  ]);
  const live = (fixes ?? []).filter((x) => x.status !== "preview");
  type Item = { id: string; cents: number | null; people: number | null; severity: string; title: string; detail: string | null; found: string; kind: string; href: string; action: string };
  const drops: Item[] = (jm?.dropoff.drops ?? [])
    .filter((d) => d.lost > 0 && d.enough && d.fix && d.monthlyCents !== 0)
    .map((d) => {
      const top = d.reasons.find((r) => r.key !== "came_back");
      return {
        id: `drop-${d.toKey}`, cents: d.monthlyCents, people: d.lost, severity: "info",
        title: d.fix!, detail: top ? `${d.lost.toLocaleString("en-CA")} people left ${d.where} in the last 30 days. ${top.evidence}` : `${d.lost.toLocaleString("en-CA")} people left ${d.where} in the last 30 days.`,
        found: `Journey Map › ${d.where}`, kind: top?.key === "outside" || top?.key === "bot" ? "recommendation" : "site fix (preview first)",
        href: withFilters(`/${siteId}/${top ? REASON_ACTION[top.key] ?? `journey-map?stage=${d.toKey}` : `journey-map?stage=${d.toKey}`}`, {}),
        action: "See how to fix",
      };
    });
  const others: Item[] = needs.map((t) => ({
    id: t.id, cents: null, people: null, severity: t.severity, title: t.title, detail: t.detail,
    found: t.href.includes("tab=website") ? "Site health › Website" : t.href.includes("site-health") ? "Site health › Tracking" : "Customers",
    kind: t.kind === "check" ? "tracking fix" : "alert", href: t.href, action: t.action,
  }));
  // Drafted recommendations (e.g. "Shift the budget" from the Area map): reviewed and approved here, never applied automatically.
  const now = Date.now();
  const openRecs = (recs ?? []).filter((r) => r.status === "open" || (r.status === "snoozed" && r.snooze_until && new Date(r.snooze_until as string).getTime() < now));
  const approved = (recs ?? []).filter((r) => r.status === "approved");
  const drafted: Item[] = openRecs.map((r) => {
    const cents = ((r.impact as { cents_month?: number } | null)?.cents_month ?? null) || null;
    const area = String(r.kind).startsWith("area_shift");
    return {
      id: `rec-${r.id}`, cents, people: null, severity: "info", title: r.title as string, detail: (r.why as string | null) ?? null,
      found: area ? "Sources › Area map" : "Recommendations", kind: "recommendation (your approval)",
      href: `/${siteId}/fix-list/rec/${r.id}`, action: "Preview",
    };
  });
  const todo = rankFixes([...drops, ...drafted, ...others]);
  const money = (c: number) => fmtMoney(c, site.currency);

  return (
    <>
      <PageHeader
        siteId={siteId}
        title="Fix list"
        sub="Every drop-off, alert and recommendation in one list, ranked by money"
        page="fix-list"
        tab={tab}
        sp={sp}
        filters={false}
        tabBadges={{ todo: todo.length || null, live: live.length || null }}
      />

      {tab === "todo" && (
        <Card>
          {todo.length === 0 ? (
            <Empty title="Nothing to fix right now">
              New problems from the tracking check, alerts and the Journey Map&apos;s drop-offs land here, most costly first.
            </Empty>
          ) : (
            <ol className="flex flex-col divide-y divide-sg-line-soft">
              {todo.map((t, i) => (
                <li key={t.id} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className={`font-mono text-sm ${t.cents ? "font-semibold text-sg-leak-text" : "text-sg-muted"}`}>
                        {t.cents ? `~${money(t.cents)}/mo` : t.people ? `${t.people.toLocaleString("en-CA")} people` : "—"}
                      </span>
                      <h2 className="font-semibold">{t.title}</h2>
                      {t.severity !== "info" && <span className="rounded-full bg-sg-line-soft px-2 text-xs text-sg-ink-2">{SEVERITY_LABEL[t.severity] ?? t.severity}</span>}
                    </div>
                    {t.detail && <p className="mt-1 text-sm text-sg-ink-2">{t.detail}</p>}
                    <p className="mt-1 text-xs text-sg-muted">Found in: {t.found} · Fix type: {t.kind}</p>
                  </div>
                  <Link
                    href={t.href}
                    className={`inline-flex min-h-11 shrink-0 items-center justify-center rounded-button px-4 text-sm font-medium ${i === 0 ? "bg-sg-signal text-white hover:bg-sg-signal-deep" : "border border-sg-line text-sg-signal-deep hover:border-sg-ink-2"}`}
                  >
                    {t.action}
                  </Link>
                </li>
              ))}
            </ol>
          )}
          {approved.length > 0 && (
            <div className="mt-4 border-t border-sg-line-soft pt-3">
              <h2 className="text-sm font-semibold">Approved, not applied yet ({approved.length})</h2>
              <ul className="mt-1 flex flex-col gap-1 text-sm">
                {approved.map((r) => (
                  <li key={r.id as string}><Link href={`/${siteId}/fix-list/rec/${r.id}`} className="text-sg-signal-deep underline underline-offset-4">{r.title as string}</Link></li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-4 border-t border-sg-line-soft pt-3 text-xs text-sg-muted">
            Ranked by money at stake a month (~ est., from the Journey Map over the last 30 days{jm?.valueLabel ? ` and your customer value: ${jm.valueLabel}` : ""}). Anything critical, like a silent tag, comes first because every other number depends on it. Drop-offs without a dollar figure show people lost{!jm?.valueLabel ? " (set your average customer value in Settings to price them)" : ""}. Nothing changes on your site or ad account without your approval.
          </p>
        </Card>
      )}

      {tab === "live" && (
        <Card title="Live fixes and their results">
          {live.length === 0 ? (
            <Empty title="No fixes live yet">
              A fix goes live only after you preview it and approve it. Each one shows its result here (more calls, fewer quits) and has one-tap undo.
            </Empty>
          ) : (
            <ul className="flex flex-col divide-y divide-sg-line-soft">
              {live.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <div className="font-medium">{x.title}</div>
                    <div className="text-xs text-sg-muted">{x.status === "paused" ? "Paused" : x.live_at ? `Live ${days(x.live_at)} days` : "Live"}</div>
                  </div>
                  <span className="text-sm text-sg-ink-2">Result: too early to tell</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {tab === "history" && (
        <Card title="Every change, newest first" source="Change log">
          {(changes ?? []).length === 0 ? (
            <Empty title="No changes yet">Connections, fixes and anything Sigmere AI or Autopilot does are logged here with a before and after, and can be undone.</Empty>
          ) : (
            <ul className="flex flex-col divide-y divide-sg-line-soft">
              {(changes ?? []).map((c) => (
                <li key={c.id} className="py-3">
                  <p className={c.undone_at ? "text-sg-muted line-through" : ""}>{c.summary}</p>
                  <p className="text-xs text-sg-muted">{when(c.created_at, site.timezone)} · {ACTOR[c.actor] ?? c.actor}{c.undone_at ? ` · undone ${when(c.undone_at, site.timezone)}` : ""}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </>
  );
}
