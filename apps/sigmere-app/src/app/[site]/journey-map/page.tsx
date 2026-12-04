import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, DeepPanel, DropReasons, fmtMoney, FlowMap } from "@hntn/sigmere-ui";
import { benchmarkSource, channelLabel, formatBenchmark, pickBenchmark, summarySentence, withFilters, type Drop } from "@hntn/sigmere";
import { supabaseServer } from "@hntn/core/supabase/server";
import { siteDetail, type SiteDetail } from "@/lib/site-detail";
import { tabOf } from "@/lib/nav";
import { pageFilters } from "@/lib/filters";
import { deepData, journeyData, REASON_ACTION as ACTION } from "@/lib/journey";
import { PageHeader } from "@/components/PageHeader";
import { Empty, Table, Td } from "@/components/report";
import { visitorLabel } from "@/lib/customers";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);

const L = ({ href, className, children, ...rest }: { href: string; className?: string; children: ReactNode; "aria-current"?: "true"; "aria-label"?: string }) => (
  <Link href={href} className={className} aria-current={rest["aria-current"]} aria-label={rest["aria-label"]}>{children}</Link>
);


export default async function JourneyMapPage({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: Promise<SP> }) {
  const { site: siteId } = await params;
  const sp = await searchParams;
  const site = await siteDetail(siteId);
  if (!site) notFound();
  const tab = tabOf("journey-map", sp.tab);
  return (
    <>
      <PageHeader siteId={siteId} title="Journey Map" sub="Where people come from, where they go, and where they drop off" page="journey-map" tab={tab} sp={sp} />
      {tab === "dropoff" ? <DropoffTab site={site} sp={sp} /> : tab === "paths" ? <PathsTab site={site} sp={sp} credit={false} /> : <PathsTab site={site} sp={sp} credit />}
    </>
  );
}

async function whoClicked(site: SiteDetail, sp: SP): Promise<string> {
  const { f } = pageFilters(sp);
  if (f.dims.camp) {
    const db = await supabaseServer();
    const { data } = await db.from("ad_spend_daily").select("campaign_name").eq("site_id", site.id).eq("campaign_id", f.dims.camp).not("campaign_name", "is", null).limit(1).maybeSingle();
    return `clicked ${data?.campaign_name ?? `campaign ${f.dims.camp}`}`;
  }
  if (f.q === "ads") return "came from your ads";
  if (f.q === "organic") return "came from search";
  if (f.q === "maps") return "came from Google Maps";
  if (f.q === "ai") return "came from AI assistants";
  return "visited";
}

async function DropoffTab({ site, sp }: { site: SiteDetail; sp: SP }) {
  const { range, pf } = pageFilters(sp);
  let data: Awaited<ReturnType<typeof journeyData>>;
  try {
    data = await journeyData(site, range, pf, await whoClicked(site, sp));
  } catch (e) {
    console.error("journey-map", e);
    return (
      <Card title="Couldn't load the Journey Map">
        <p className="text-sg-ink-2">Something went wrong reading your visits. Nothing is lost; try again in a minute.</p>
        <Link href={withFilters(`/${site.id}/journey-map`, sp)} className="mt-3 inline-flex min-h-11 items-center text-sg-signal underline">Try again</Link>
      </Card>
    );
  }
  const d = data.dropoff;
  const money = (c: number) => fmtMoney(c, site.currency);
  const here = (extra: Record<string, string | null>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(extra)) if (v !== null) q.set(k, v);
    return withFilters(`/${site.id}/journey-map?${q}`, sp);
  };

  if (!d.total) {
    return (
      <Empty title="No visitors in this period yet" action={{ href: withFilters(`/${site.id}/site-health?tab=tracking`, sp), label: "Check the tag" }}>
        The flow fills in as people visit. Try a longer date range, or clear a filter.
      </Empty>
    );
  }

  const raw = Number(one(sp.drop));
  // ?stage=<key> (from a customer's journey) selects the drop into that step, or the next one this site has
  const stageKeys = ["landed", "stayed", "saw_service", "saw_product", "saw_pricing", "added", "checkout", "started", "done"];
  const want = one(sp.stage);
  const byStage = want ? d.drops.findIndex((x) => stageKeys.indexOf(x.toKey) >= stageKeys.indexOf(want)) : -1;
  const selected = Number.isInteger(raw) && d.drops[raw] ? raw : byStage >= 0 ? byStage : d.costliest ?? 0;
  const drop = d.drops[selected];
  const deep = one(sp.deep) === "1" && drop ? await deepData(site, data, selected, site.currency) : null;
  const place = { industry: site.industry, city: site.city, region: site.region, country: site.country };
  const convBench = pickBenchmark(data.bench, "visit_to_booked", place);
  const doneLabel = d.kind === "store" ? "Paid" : "Booked";

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-wrap items-center gap-x-8 gap-y-4 rounded-card border border-sg-line bg-sg-surface px-5 py-4">
        <p className="m-0 flex-[1_1_420px] text-lg leading-relaxed">{summarySentence(d, data.who)}</p>
        <div className="flex flex-wrap gap-6">
          <div>
            <div className="text-xs text-sg-muted">{doneLabel}</div>
            <div className="font-display text-[32px] font-semibold">{((d.done / d.total) * 100).toFixed(1)}%</div>
            <div className="text-xs text-sg-muted">{convBench ? `similar businesses: ${formatBenchmark(convBench, site.currency)} · ${benchmarkSource(convBench)}` : "similar businesses: — (not enough data for your area yet)"}</div>
          </div>
          <div>
            <div className="text-xs text-sg-muted">Lost, est.</div>
            <div className="font-display text-[32px] font-semibold text-sg-leak-text">{d.monthlyCents !== null ? `~${money(d.monthlyCents)}` : "—"}</div>
            <div className="text-xs text-sg-muted">{d.monthlyCents !== null ? `a month, all steps · value ${data.valueLabel}` : data.valueLabel ? "needs a normal rate for at least one step" : "Set your average customer value in Settings"}</div>
          </div>
        </div>
      </section>

      <section aria-labelledby="flow-h" className="flex flex-col gap-3 rounded-card border border-sg-line bg-sg-surface px-5 py-4">
        <div className="flex flex-wrap justify-between gap-2">
          <h2 id="flow-h" className="text-lg font-semibold">Follow the {d.total.toLocaleString("en-CA")} visitors</h2>
          <span className="text-[13px] text-sg-muted">
            <span aria-hidden className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-sg-signal" />kept going ·{" "}
            <span aria-hidden className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-sg-leak" />dropped off · pick a drop to see why
          </span>
        </div>
        <FlowMap data={d} selected={drop ? selected : null} money={money} link={L} hrefFor={(i) => here({ tab: "dropoff", drop: String(i) })} />
        {d.skipped.length ? (
          <p className="text-xs text-sg-muted">
            Not shown: {d.skipped.map((s) => s.label).join(", ")}. {d.skipped[0]!.why.replace(/^No \w+ pages/, "No pages of that type")}{" "}
            <Link href={withFilters(`/${site.id}/site-health?tab=website#page-types`, sp)} className="text-sg-signal underline">Set page types</Link>
          </p>
        ) : null}
      </section>

      {drop ? (
        <section className="flex flex-wrap gap-4">
          <div className="flex min-w-0 flex-[3_1_480px] flex-col gap-3 rounded-card border border-sg-line bg-sg-surface p-5">
            <DropReasons drop={drop} googleAds={data.googleAds} link={L} actionHref={(k) => withFilters(`/${site.id}/${ACTION[k] ?? "fix-list?tab=todo"}`, sp)} />
            <Link
              href={deep ? here({ tab: "dropoff", drop: String(selected) }) : here({ tab: "dropoff", drop: String(selected), deep: "1" }) + "#deep"}
              aria-expanded={!!deep}
              className="inline-flex min-h-11 items-center gap-2 self-start rounded-button border border-sg-ink bg-sg-surface px-4 text-sm font-semibold text-sg-ink no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sg-signal"
            >
              {deep ? "Hide the deeper look" : "Go deeper: benchmarks, trend and the math"}
              <span className="rounded-full bg-sg-ink px-[7px] py-0.5 text-[11px] font-semibold text-white">Pro</span>
            </Link>
          </div>
          <div className="flex min-w-0 flex-[2_1_320px] flex-col gap-4">
            <People drop={drop} siteId={site.id} sp={sp} />
            <FastestFix drop={drop} siteId={site.id} sp={sp} />
          </div>
        </section>
      ) : null}

      {deep && drop ? (
        <div id="deep">
          <DeepPanel
            title={`${drop.lost.toLocaleString("en-CA")} people left ${drop.where}`}
            {...deep}
            link={L}
            onCloseHref={here({ tab: "dropoff", drop: String(selected) })}
            ask={
              <div className="rounded-control bg-sg-paper p-4">
                <h3 className="text-sm font-semibold">Ask about this drop</h3>
                <p className="mt-1 text-sm text-sg-ink-2">Answers use only the numbers on this page and name their source.</p>
                <form action={`/${site.id}/ask`} className="mt-2 flex flex-wrap gap-2">
                  <label htmlFor="ask-drop" className="sr-only">Question</label>
                  <input id="ask-drop" name="q" defaultValue={`Why do people leave ${drop.where}?`} className="min-h-11 min-w-0 flex-1 rounded-control border border-sg-line bg-sg-surface px-3 text-sm" />
                  <button type="submit" className="min-h-11 rounded-button border border-sg-ink px-4 text-sm font-semibold">Ask</button>
                </form>
              </div>
            }
          />
        </div>
      ) : null}
    </div>
  );
}

function People({ drop, siteId, sp }: { drop: Drop; siteId: string; sp: SP }) {
  return (
    <div className="flex flex-col gap-1 rounded-card border border-sg-line bg-sg-surface p-[18px]">
      <h2 className="text-base font-semibold">People who left here</h2>
      {drop.examples.length === 0 ? (
        <p className="py-2 text-sm text-sg-muted">Nobody left at this step in this period.</p>
      ) : (
        drop.examples.map((p) => {
          const body = (
            <>
              <span className="flex justify-between text-[13px]">
                <b>{visitorLabel(p.visitor_id)}</b>
                <span className="text-sg-muted">{new Date(p.at).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}</span>
              </span>
              <span className="truncate text-[13px] text-sg-ink-2">{p.path.length ? p.path.join(" → ") : "—"}</span>
              <span className="text-[13px] font-semibold text-sg-signal">Open journey →</span>
            </>
          );
          return (
            <Link key={p.visitor_id} href={withFilters(`/${siteId}/customers/${p.lead_id ?? `v-${encodeURIComponent(p.visitor_id)}`}`, sp)} className="flex flex-col gap-0.5 border-t border-sg-line-soft py-3 text-sg-ink no-underline">{body}</Link>
          );
        })
      )}
      {["done", "checkout"].includes(drop.toKey) && drop.lost > drop.examples.length && (
        <Link href={withFilters(`/${siteId}/customers?tab=dropped`, sp)} className="inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">
          See all who started and left
        </Link>
      )}
      <p className="pt-1 text-xs text-sg-muted">Visitors stay anonymous until they give their details.</p>
    </div>
  );
}

function FastestFix({ drop, siteId, sp }: { drop: Drop; siteId: string; sp: SP }) {
  if (!drop.fix) return null;
  return (
    <div className="flex flex-col gap-2.5 rounded-card bg-sg-leak-tint p-[18px]">
      <span className="text-xs font-semibold text-sg-leak-text">FASTEST FIX FOR THIS DROP</span>
      <p className="m-0 text-[15px] text-sg-leak-text">{drop.fix}</p>
      <Link href={withFilters(`/${siteId}/fix-list?tab=todo`, sp)} className="inline-flex min-h-11 items-center self-start rounded-button bg-sg-signal px-4 text-sm font-semibold text-white no-underline hover:bg-sg-signal-deep focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sg-signal">
        Preview the fix
      </Link>
    </div>
  );
}

/** Common paths (channel sequences to a customer) and Who gets credit (started it, closed it, shared). */
async function PathsTab({ site, sp, credit }: { site: SiteDetail; sp: SP; credit: boolean }) {
  const { range, pf } = pageFilters(sp);
  const db = await supabaseServer();
  const { data, error } = await db.rpc("report_paths", { p_site: site.id, p_from: range.from.toISOString(), p_to: range.to.toISOString(), p_f: pf });
  if (error) {
    return <Card title="Couldn't load paths"><p className="text-sg-ink-2">Try again in a minute.</p></Card>;
  }
  const rows = (data ?? []) as { id: string; booked: boolean; won: boolean; chans: string[] }[];
  if (!rows.length) return <Empty title="No customers in this period yet">Paths appear once people call, send a form or book.</Empty>;
  // collapse repeats: Google Ads → Google Ads → Organic = Google Ads → Organic
  const seqs = rows.map((r) => ({ ...r, seq: r.chans.filter((c, i) => c !== r.chans[i - 1]) }));
  if (!credit) {
    const byPath = new Map<string, { n: number; booked: number }>();
    for (const r of seqs) {
      const k = r.seq.map(channelLabel).join(" → ");
      const x = byPath.get(k) ?? { n: 0, booked: 0 };
      x.n++;
      if (r.booked) x.booked++;
      byPath.set(k, x);
    }
    const top = [...byPath.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 15);
    return (
      <Card title="Most common paths to a customer" source="Sigmere tag · channels in order, up to when they reached out">
        <Table head={["Path", "Customers", "Share", "Booked"]} caption="Common paths">
          {top.map(([k, x]) => (
            <tr key={k}><Td first>{k}</Td><Td>{x.n}</Td><Td>{pct(x.n / rows.length)}</Td><Td>{x.booked}</Td></tr>
          ))}
        </Table>
        <p className="mt-3 text-xs text-sg-muted">{rows.length} customers in this period. Paths with one step came straight from that channel.</p>
      </Card>
    );
  }
  const c = new Map<string, { started: number; closed: number; shared: number; any: number }>();
  const get = (k: string) => c.get(k) ?? c.set(k, { started: 0, closed: 0, shared: 0, any: 0 }).get(k)!;
  for (const r of seqs) {
    get(r.seq[0]!).started++;
    get(r.seq[r.seq.length - 1]!).closed++;
    for (const ch of new Set(r.seq)) get(ch).any++;
    for (const ch of r.seq) get(ch).shared += 1 / r.seq.length;
  }
  const list = [...c.entries()].sort((a, b) => b[1].shared - a[1].shared);
  return (
    <Card title="Who gets credit" source="Sigmere tag · each customer counted once">
      <Table head={["Channel", "Started it", "Closed it", "Shared credit", "Helped (any step)"]} caption="Credit by channel">
        {list.map(([k, x]) => (
          <tr key={k}><Td first>{channelLabel(k)}</Td><Td>{x.started}</Td><Td>{x.closed}</Td><Td>{x.shared.toFixed(1)} ({pct(x.shared / rows.length)})</Td><Td>{x.any}</Td></tr>
        ))}
      </Table>
      <p className="mt-3 text-xs text-sg-muted">
        Started it = first channel. Closed it = last channel before they reached out (what Google or Meta would claim alone). Shared credit splits each customer evenly across the channels on their path.
      </p>
    </Card>
  );
}
