import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, fmtMoney, MiniFlow, PathChips, StatusDot } from "@hntn/sigmere-ui";
import {
  benchmarkSource, busiestTimes, change, channelLabel, clientValue, costPer, DAY_NAMES, formatBenchmark, funnel, hourLabel,
  hasSegment, industryByKey, journeyChips, pickBenchmark, rangeLabel, unsupported, unsupportedNote, withFilters, type ValueEstimateRow,
} from "@hntn/sigmere";
import { supabaseServer } from "@hntn/core/supabase/server";
import { siteDetail } from "@/lib/site-detail";
import { benchmarksFor, latestChecks, needsYou, overview, websiteReport } from "@/lib/report";
import { Bars, Empty, Locked, SEVERITY_LABEL, Table, Td, Tile } from "@/components/report";
import { PageHeader } from "@/components/PageHeader";
import { DetailSwitch } from "@/components/TopControls";
import { pageFilters } from "@/lib/filters";
import { journeyData } from "@/lib/journey";
import { shortName, visitorLabel, visitsFor } from "@/lib/customers";
import { confirmedBookings } from "@/lib/bookings";

export const dynamic = "force-dynamic";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function OverviewPage({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: SP }) {
  const { site: siteId } = await params;
  const sp = await searchParams;
  const site = await siteDetail(siteId);
  if (!site) notFound();
  const { f, range, pf } = pageFilters(sp);
  const detailed = sp.view === "detailed";
  const place = { industry: site.industry, city: site.city, region: site.region, country: site.country };
  const industryLabel = site.industry ? industryByKey(site.industry)?.label ?? site.industry : null;

  const db = await supabaseServer();
  const [{ cur, prev }, bench, needs, checks, web, { data: est }, { data: done }, jm, { data: latestRaw }, booked] = await Promise.all([
    overview(siteId, range, pf),
    benchmarksFor(place),
    needsYou(siteId),
    latestChecks(siteId, 1),
    detailed ? websiteReport(siteId, range, pf) : Promise.resolve(null),
    db.from("value_estimates").select("*").eq("industry", site.industry ?? ""),
    db.from("changes").select("id, summary, actor, created_at, undone_at").eq("site_id", siteId).in("actor", ["autopilot", "sigmere_ai"]).gte("created_at", new Date(Date.now() - 7 * 86_400_000).toISOString()).order("created_at", { ascending: false }).limit(5),
    journeyData(site, range, pf, "visited").catch((e) => { console.error("overview journey", e); return null; }),
    db.from("leads").select("id, ts, kind, status, visitor_id, offline, value_cents, fields_safe").eq("site_id", siteId).eq("is_test", false).eq("is_spam", false).is("dedupe_of", null)
      .gte("ts", range.from.toISOString()).lt("ts", range.to.toISOString()).order("ts", { ascending: false }).limit(5),
    confirmedBookings(siteId, range, site.timezone).catch((e) => { console.error("overview bookings", e); return null; }),
  ]);
  type LatestRow = { id: string; ts: string; kind: string; status: string; visitor_id: string | null; offline: string | null; value_cents: number | null; fields_safe: Record<string, unknown> | null };
  const latest = (latestRaw ?? []) as LatestRow[];
  const latestVisits = await visitsFor(siteId, new Map(latest.filter((l) => l.visitor_id).map((l) => [l.visitor_id!, new Date(l.ts)])), { maxVisits: 8 }).catch(() => new Map());

  const money = (c: number | null) => (c == null ? "—" : fmtMoney(c, site.currency));
  const outcomesKnown = cur.with_outcome > 0;
  // Spend can't be split by page, device, visitor, keyword or area: cost tiles then show "—" with the reason.
  const spendBlocked = unsupportedNote(unsupported(f, "spend"));
  const spend = spendBlocked ? null : cur.spend_cents;
  const cpl = costPer(spend, cur.leads);
  const cpb = outcomesKnown ? costPer(spend, cur.booked) : null;
  const cplBench = pickBenchmark(bench, "cpl", place);
  const benchText = cplBench ? `Typical cost per lead: ${formatBenchmark(cplBench, site.currency)} · ${benchmarkSource(cplBench)}` : null;
  const spendNote = spend ? "Your entered ad spend ÷ Sigmere tag" : null;
  const unlockSpend = "Add your monthly ad spend in Settings (Google Ads connects in the next phase)";
  const flow = funnel({ visits: cur.visits, engaged: cur.engaged, reached_out: cur.reached_out, leads: cur.leads, booked: cur.booked, won: cur.won, outcomesKnown });
  const top = cur.by_channel[0];
  const value = clientValue({ ownerCents: site.avg_client_value_cents, ownerSource: site.value_source, estimates: (est ?? []) as ValueEstimateRow[], place, industryLabel, estimateApproved: site.estimate_approved });
  const check = checks[0];
  const noData = cur.visits === 0 && cur.leads === 0;

  const heroText = cpb != null ? money(cpb) : "—";
  const heroNote = cpb != null ? spendNote! : spendBlocked ? "Ad spend can't be split by these filters, so cost per booked job isn't shown." : !spend ? unlockSpend : !outcomesKnown ? "Mark customers as Booked in Customers to see this" : "No booked jobs in this period yet";

  const sources = (
    <Card title="Where leads came from" source="Sigmere tag">
      {cur.by_channel.length ? (
        <Bars rows={cur.by_channel.map((c) => ({ label: channelLabel(c.channel), n: c.leads, sub: outcomesKnown ? `${c.booked} booked` : undefined }))} />
      ) : (
        <Empty title="No leads in this period yet">Calls tapped, forms sent and bookings show up here within a minute, with where each came from.</Empty>
      )}
    </Card>
  );

  const steps = (
    <Card title="From click to client" source="Sigmere tag">
      <ol className="flex flex-col gap-2">
        {flow.steps.map((s, i) => {
          const leak = flow.biggestDrop?.key === s.key;
          return (
            <li key={s.key} className={`flex items-baseline justify-between gap-3 rounded-control px-3 py-2 ${leak ? "bg-sg-leak-tint" : ""}`}>
              <span className="text-sm text-sg-ink-2">{i + 1}. {s.label}</span>
              <span className="text-right">
                <span className="font-mono tabular-nums">{s.n == null ? "—" : s.n.toLocaleString("en-CA")}</span>
                {s.rate != null && <span className={`ml-2 text-xs ${leak ? "font-semibold text-sg-leak-text" : "text-sg-muted"}`}>{Math.round(s.rate * 100)}% of the step before{leak ? " · biggest drop" : ""}</span>}
              </span>
            </li>
          );
        })}
      </ol>
      {!outcomesKnown && <p className="mt-3 text-xs text-sg-muted">Booked and clients show “—” until you mark outcomes in Customers (or connect your CRM).</p>}
    </Card>
  );

  const needsCard = (n: number) => (
    <Card title="Needs you" source={needs.length ? `${needs.length} open` : undefined}>
      {needs.length === 0 ? (
        <p className="text-sm text-sg-ink-2">Nothing needs you right now.{!check && <> Run a <Link className="underline" href={`/${siteId}/site-health?tab=tracking`}>tracking check</Link> to look for problems.</>}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {needs.slice(0, n).map((x) => (
            <li key={x.id} className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium">{x.title}</p>
                {x.detail && <p className="text-sm text-sg-ink-2">{x.detail}</p>}
                <p className="text-xs text-sg-muted">{SEVERITY_LABEL[x.severity] ?? x.severity}</p>
              </div>
              <Link href={x.href} className="inline-flex min-h-11 items-center rounded-button border border-sg-line px-3 text-sm font-medium hover:border-sg-ink-2">{x.action}</Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );

  const doneCard = (
    <Card title="Done for you this week">
      {done?.length ? (
        <ul className="flex flex-col gap-2 text-sm">{done.map((d) => <li key={d.id as string}>{d.summary as string}</li>)}</ul>
      ) : (
        <p className="text-sm text-sg-ink-2">Nothing yet. When site fixes are switched on (always with your OK), each change shows here with Undo.</p>
      )}
    </Card>
  );

  const dd = jm?.dropoff ?? null;
  const worst = dd && dd.costliest !== null ? dd.drops[dd.costliest] : null;
  const lostTile = (
    <Tile
      label="Lost to drop-off"
      text={dd?.monthlyCents != null ? `~${money(dd.monthlyCents)}` : "—"}
      note={dd?.monthlyCents != null ? `est. a month, all steps · value ${jm?.valueLabel ?? ""}` : !jm ? "Couldn't load the Journey Map" : !jm.valueLabel ? "Set your average customer value in Settings to see this in dollars" : "Needs a normal rate for at least one step (3 months of your own history or local benchmarks)"}
    />
  );
  const dropCard = (
    <Card title="Where visitors drop off">
      {!jm ? (
        <p className="text-sm text-sg-ink-2">Couldn&apos;t load the Journey Map. Try again in a minute.</p>
      ) : !dd || !dd.total ? (
        <p className="text-sm text-sg-ink-2">No visitors in this period yet. The chart fills in as people visit.</p>
      ) : (
        <>
          <MiniFlow data={dd} />
          {worst && (
            <div className="mt-4 rounded-control bg-sg-leak-tint p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-sg-leak-text">{(worst.monthlyCents ?? 0) > 0 ? "Costs you the most" : "Most people lost"}</p>
              <p className="mt-1 text-sm">
                <strong>{worst.lost.toLocaleString("en-CA")} people</strong> left {worst.where}
                {worst.reasons[0] && worst.enough && worst.reasons[0].key !== "came_back" ? `, most often: ${worst.reasons[0].what.toLowerCase()}` : ""}.
                {(worst.monthlyCents ?? 0) > 0 ? ` About ${money(worst.monthlyCents!)} a month (est.).` : ""}
              </p>
              {worst.fix && (
                <Link href={withFilters(`/${siteId}/fix-list?tab=todo`, sp)} className="mt-2 inline-flex min-h-11 items-center rounded-button bg-sg-signal px-4 text-sm font-medium text-white hover:bg-sg-signal-deep">Preview the fix</Link>
              )}
            </div>
          )}
        </>
      )}
      <Link href={withFilters(`/${siteId}/journey-map`, sp)} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">Open Journey Map</Link>
    </Card>
  );
  const STATUS_WORD: Record<string, string> = { new: "Waiting", booked: "Booked", showed: "Showed", won: "Paid", lost: "Not a fit", unknown: "—" };
  const latestCard = (
    <Card title="Latest customers">
      {latest.length ? (
        <ul className="flex flex-col divide-y divide-sg-line-soft">
          {latest.map((l) => (
            <li key={l.id} className="py-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link href={withFilters(`/${siteId}/customers/${l.id}`, sp)} className="font-medium underline-offset-4 hover:underline">
                  {shortName(l.fields_safe) ?? (l.offline ? "Offline customer" : l.kind === "call" ? "Phone call" : visitorLabel(l.visitor_id))}
                </Link>
                <span className="text-xs text-sg-muted">
                  {new Date(l.ts).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: site.timezone })} · {l.status === "won" && l.value_cents != null ? `Paid ${money(l.value_cents)}` : STATUS_WORD[l.status] ?? l.status}
                </span>
              </div>
              <div className="mt-1">
                <PathChips chips={journeyChips(l.visitor_id ? latestVisits.get(l.visitor_id) ?? [] : [], { kind: "lead", lead: l.kind as "call", status: l.status, offline: l.offline }, 6)} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-sg-ink-2">No customers in this period yet.</p>
      )}
      <Link href={withFilters(`/${siteId}/customers`, sp)} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">All customers</Link>
    </Card>
  );

  const bookedCard = booked && (
    <Card title="Confirmed bookings" source={`Google Analytics · “${booked.event}”${booked.lastSync ? ` · synced ${new Date(booked.lastSync).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: site.timezone })}` : ""}`}>
      {hasSegment(f) ? (
        <p className="text-sm text-sg-ink-2">— Google Analytics bookings can&apos;t be split by these filters. Clear the filters to see them.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
            <div><span className="font-display text-[32px] font-semibold">{booked.total.toLocaleString("en-CA")}</span> <span className="text-sm text-sg-muted">booked</span></div>
            <div className="text-sm text-sg-ink-2">from {booked.clicks.toLocaleString("en-CA")} booking clicks Sigmere saw</div>
            {booked.googleAdsCostPer != null && <div className="text-sm"><b>{money(booked.googleAdsCostPer)}</b> <span className="text-sg-ink-2">per Google Ads booking ({booked.googleAdsBookings})</span></div>}
          </div>
          {range.compare && booked.prevTotal != null && <p className="mt-1 text-xs text-sg-muted">Before: {booked.prevTotal}</p>}
          {booked.byChannel.length > 0 ? (
            <Table head={["Source", "Booked", "Booking clicks"]} caption="Confirmed bookings by source">
              {booked.byChannel.slice(0, 8).map((c) => (
                <tr key={c.channel}><Td first>{channelLabel(c.channel)}</Td><Td>{c.bookings}</Td><Td className="text-sg-muted">{c.clicks ?? "—"}</Td></tr>
              ))}
            </Table>
          ) : <p className="mt-2 text-sm text-sg-ink-2">No bookings reported in this period.</p>}
          <p className="mt-2 text-xs text-sg-muted">Counted by your booking tool and reported by Google Analytics; where each came from is Analytics&apos; view. Counts only, never who booked.</p>
        </>
      )}
    </Card>
  );

  if (!detailed) {
    return (
      <>
        <PageHeader siteId={siteId} title="Overview" sub={rangeLabel(f)} sp={sp} right={<DetailSwitch />} />
        {noData && site.status === "waiting_for_tag" && (
          <div className="mb-6"><Empty title="Waiting for your tag" action={{ href: `/${siteId}/install`, label: "Install the tag" }}>Numbers start the moment the tag sees its first visit.</Empty></div>
        )}
        <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
          <Tile size="hero" label="Cost per booked job" text={heroText} note={heroNote} benchmark={benchText} delta={range.compare && prev ? change(cpb, outcomesKnown ? costPer(prev.spend_cents, prev.booked) : null) : undefined} goodWhenUp={false} />
          {needsCard(1)}
        </div>
        <p className="mt-4 text-lg">
          <strong className="font-semibold">{cur.leads.toLocaleString("en-CA")} lead{cur.leads === 1 ? "" : "s"}</strong>
          {" · "}
          {outcomesKnown ? `${cur.booked} booked` : "booked —"}
          {top ? <> · most from <strong className="font-semibold">{channelLabel(top.channel)}</strong></> : null}
          {cur.spam_blocked > 0 && <span className="text-sg-ink-2"> · {cur.spam_blocked} spam kept out</span>}
        </p>
        <div className="mt-4 grid gap-4 lg:grid-cols-[1.3fr_1fr]">
          {dropCard}
          <div className="flex flex-col gap-4">
            {lostTile}
            {latestCard}
          </div>
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {steps}
          {sources}
        </div>
        {bookedCard && <div className="mt-4">{bookedCard}</div>}
        <div className="mt-4">{doneCard}</div>
      </>
    );
  }

  // ---------------------------------------------------------------- Detailed
  const d = (now: number | null, before: number | null | undefined) => (range.compare && prev ? change(now, before ?? null) : undefined);
  const times = busiestTimes(cur.by_hour, cur.by_dow);
  const failing = (check?.results.items ?? []).filter((i) => i.ok === false);

  return (
    <>
      <PageHeader siteId={siteId} title="Overview" sub={`${rangeLabel(f)} · detailed`} sp={sp} right={<DetailSwitch />} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Tile label="Visits" text={cur.visits.toLocaleString("en-CA")} note="Sigmere tag" delta={d(cur.visits, prev?.visits)} />
        <Tile label="Leads" text={cur.leads.toLocaleString("en-CA")} note={`Sigmere tag · ${cur.calls} calls, ${cur.forms} forms, ${cur.bookings} bookings`} benchmark={cur.visits ? `${((cur.leads / cur.visits) * 100).toFixed(1)}% of visits` : null} delta={d(cur.leads, prev?.leads)} />
        <Tile label="Cost per lead" text={money(cpl)} note={cpl != null ? spendNote! : unlockSpend} benchmark={benchText} delta={d(cpl, prev ? costPer(prev.spend_cents, prev.leads) : null)} goodWhenUp={false} />
        <Tile label="Booked" text={outcomesKnown ? cur.booked.toLocaleString("en-CA") : "—"} note={outcomesKnown ? "Marked in Customers" : "Mark customers as Booked in Customers to see this"} delta={outcomesKnown ? d(cur.booked, prev?.booked) : undefined} />
        <Tile label="Cost per booked job" text={heroText} note={heroNote} delta={d(cpb, prev && outcomesKnown ? costPer(prev.spend_cents, prev.booked) : null)} goodWhenUp={false} />
      </div>

      {bookedCard && <div className="mt-4">{bookedCard}</div>}

      <Card title="What Sigmere did for you" className="mt-4">
        <dl className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {[
            ["Spam kept out of your numbers", cur.spam_blocked.toLocaleString("en-CA"), "Sigmere tag"],
            ["Double counts removed", cur.duplicates_removed.toLocaleString("en-CA"), "Sigmere tag"],
            ["Saved on wasted searches", "—", "Connect Google Ads"],
            ["Moved from dead areas", "—", "Connect Google Ads"],
            ["Booked jobs sent back to Google", "—", "Connect Google Ads"],
          ].map(([l, v, s]) => (
            <div key={l}>
              <dt className="text-sm text-sg-muted">{l}</dt>
              <dd className="font-display text-2xl font-semibold">{v}</dd>
              <dd className="text-xs text-sg-muted">{s}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        {needsCard(3)}
        <Card title="Tracking" source={check ? `Checked ${new Date(check.run_at).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}` : undefined}>
          <div className="flex items-baseline gap-3">
            <span className="font-display text-[32px] font-semibold">{check?.score ?? "—"}</span>
            <span className="text-sm text-sg-muted">{check ? "/ 100" : "Run your first check"}</span>
          </div>
          <StatusDot tone={site.status === "live" ? "ok" : site.status === "silent" ? "bad" : "off"} label={site.status === "live" ? "Tag live" : site.status === "silent" ? "Tag silent" : "Waiting for your tag"} />
          {failing.length > 0 && <p className="mt-2 text-sm text-sg-ink-2">{failing.length} thing{failing.length === 1 ? "" : "s"} to fix: {failing.slice(0, 2).map((f) => f.label.toLowerCase()).join(", ")}{failing.length > 2 ? "…" : ""}</p>}
          <Link href={`/${siteId}/site-health?tab=tracking`} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">Open tracking</Link>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {steps}
        <Card title="Sources and what platforms claim" source="Sigmere tag">
          {cur.by_channel.length ? (
            <Table head={["Source", "Leads", "Booked", "Platform says"]} caption="Leads by source">
              {cur.by_channel.map((c) => (
                <tr key={c.channel}>
                  <Td first>{channelLabel(c.channel)}</Td>
                  <Td>{c.leads}</Td>
                  <Td>{outcomesKnown ? c.booked : "—"}</Td>
                  <Td className="text-sg-muted">{["google_ads", "meta_paid", "bing_ads"].includes(c.channel) ? "— connect" : "n/a"}</Td>
                </tr>
              ))}
            </Table>
          ) : (
            <Empty title="No leads in this period yet" />
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="When leads come in" source="Sigmere tag · your time zone">
          {cur.leads ? (
            <>
              <Bars rows={cur.by_dow.map((n, i) => ({ label: DAY_NAMES[i]!, n }))} highlight={times.day ? DAY_NAMES[times.day - 1] : undefined} />
              {times.hour != null && <p className="mt-3 text-sm text-sg-ink-2">Busiest hour: {hourLabel(times.hour)}–{hourLabel((times.hour + 1) % 24)}.</p>}
            </>
          ) : (
            <Empty title="No leads in this period yet" />
          )}
        </Card>
        <Card title="Website health" source="Sigmere tag · real visitors">
          {web ? (
            <dl className="grid grid-cols-2 gap-4">
              <div><dt className="text-sm text-sg-muted">Page errors</dt><dd className="font-display text-2xl font-semibold">{web.errors.reduce((s, e) => s + e.n, 0)}</dd></div>
              <div><dt className="text-sm text-sg-muted">Frustrated clicks</dt><dd className="font-display text-2xl font-semibold">{web.clicks.reduce((s, e) => s + e.n, 0)}</dd></div>
              <div><dt className="text-sm text-sg-muted">Loads on phones</dt><dd className="font-display text-2xl font-semibold">{web.speed.lcp_p75 ? `${(web.speed.lcp_p75 / 1000).toFixed(1)} s` : "—"}</dd><dd className="text-xs text-sg-muted">{web.speed.lcp_p75 ? "Most phone visitors · goal 2.5 s" : "Needs phone visits"}</dd></div>
              <div><dt className="text-sm text-sg-muted">Forms sent</dt><dd className="font-display text-2xl font-semibold">{web.forms.length ? `${Math.round((web.forms.reduce((s, f) => s + f.sent, 0) / Math.max(1, web.forms.reduce((s, f) => s + f.started, 0))) * 100)}%` : "—"}</dd><dd className="text-xs text-sg-muted">{web.forms.length ? "of forms started" : "No forms started yet"}</dd></div>
            </dl>
          ) : null}
          <Link href={`/${siteId}/site-health?tab=website`} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">Open website</Link>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        {dropCard}
        <div className="flex flex-col gap-4">
          {lostTile}
          {latestCard}
        </div>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Card title="Area map">
          <p className="text-sm text-sg-ink-2">Spend and customers by postal area, with what to cut, reduce or boost.</p>
          <Link href={withFilters(`/${siteId}/sources?tab=map`, sp)} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">Open the Area map</Link>
        </Card>
        <Locked title="AI changes and live fixes" unlock="Every change Sigmere makes, with its result and Undo. Arrives with site fixes." />
      </div>
    </>
  );
}
