import type { ReactNode } from "react";
import Link from "next/link";
import { ActionBadge, AreaLegend, AreaTiles, AREA_STYLE, Card, fmtMoney, MiniFlow, ShareBars } from "@hntn/sigmere-ui";
import {
  AREA_ACTIONS, areaChange, MIN_LOCATED_CUSTOMERS, benchmarkSource, filterQueryString, formatBenchmark, MIN_AREA_VISITS, pickBenchmark, withFilters,
  type Area, type AreaAction, type Dropoff,
} from "@hntn/sigmere";
import type { SiteDetail } from "@/lib/site-detail";
import { pageFilters } from "@/lib/filters";
import { areasData, type AreasData } from "@/lib/areas";
import { journeyData, sliceDropoff } from "@/lib/journey";
import { benchmarksFor } from "@/lib/report";
import { Empty, Locked, Table, Td } from "@/components/report";
import { AreaMap, type AreaShape } from "@/components/AreaMap";
import { DraftShiftButton } from "./client";

type SP = Record<string, string | undefined>;
const METRICS = [
  { key: "gap", label: "Spend vs customers" },
  { key: "spend", label: "Spend" },
  { key: "customers", label: "Customers" },
  { key: "cost", label: "Cost per customer" },
  { key: "looking", label: "People looking" },
] as const;
type Metric = (typeof METRICS)[number]["key"];
const SHADES = ["#E3F2EE", "#B9DFD3", "#7FB8A9", "#2C7A66", "#084C3F"]; // text on each passes 4.5:1
const ROW_CAP = 25;
const METHOD: Record<string, string> = { crm: "the booking tool or CRM record", form: "the postal code on the form", tag: "the tag's approximate visitor location" };

const L = ({ href, className, children, style, scroll, ...rest }: { href: string; className?: string; children: ReactNode; "aria-current"?: "true"; "aria-label"?: string; scroll?: boolean; style?: { background: string; color: string } }) => (
  <Link href={href} className={className} style={style} scroll={scroll} aria-current={rest["aria-current"]} aria-label={rest["aria-label"]}>{children}</Link>
);

export async function AreaMapTab({ site, sp }: { site: SiteDetail; sp: SP }) {
  const { range, pf } = pageFilters(sp);
  let data: AreasData;
  try {
    data = await areasData(site, range, pf);
  } catch (e) {
    console.error("areas", e);
    return (
      <Card title="Couldn't load the Area map">
        <p className="text-sg-ink-2">Something went wrong reading spend and customers by area. Nothing is lost; try again in a minute.</p>
      </Card>
    );
  }
  const { report, raw } = data;
  const money = (c: number) => fmtMoney(c, site.currency);
  const metric: Metric = (METRICS.find((m) => m.key === sp.metric)?.key ?? "gap") as Metric;
  const unit = report.unit;

  if (!report.areas.length) {
    if (!raw.spend_synced && !data.googleAds) {
      return <Locked title="Area map" unlock="Connect Google Ads (Settings › Connections) to see spend by postal area next to where customers come from. Customers' areas show here too once they give a postal code or the tag sees their approximate location." />;
    }
    return <Empty title="No area data in this period yet">Spend by area comes from Google Ads; customers' areas come from the postal code they give or the tag&apos;s approximate location. Try a longer date range.</Empty>;
  }

  const pickRaw = (sp.pick ?? "").toUpperCase();
  const sel = report.areas.find((a) => a.code === pickRaw) ?? report.areas[0]!;
  const qs = filterQueryString(sp);
  const href = (extra: Record<string, string>) => {
    const q = new URLSearchParams(Object.entries(sp).filter(([, v]) => v != null) as [string, string][]);
    for (const [k, v] of Object.entries(extra)) q.set(k, v);
    q.set("tab", "map");
    return `/${site.id}/sources?${q}`;
  };
  const hrefs = Object.fromEntries(report.areas.map((a) => [a.code, href({ pick: a.code })]));
  const valueOf = (a: Area): string => {
    if (metric === "spend") return a.cents ? money(a.cents) : "$0";
    if (metric === "customers") return `${a.customers} ${unit}`;
    if (metric === "cost") return a.costEach != null ? money(a.costEach) : "—";
    if (metric === "looking") return "—";
    if (!a.cents && !a.customers) return a.visits ? `${a.visits} visits` : "—";
    return `${a.gap > 0 ? "+" : ""}${a.gap.toFixed(1)} pts`;
  };
  const metricVal = (a: Area): number | null =>
    metric === "spend" ? a.cents : metric === "customers" ? a.customers : metric === "cost" ? a.costEach : null;
  const max = Math.max(1, ...report.areas.map((a) => metricVal(a) ?? 0));
  const shade = (a: Area) => {
    const v = metricVal(a);
    if (metric === "gap" || metric === "looking") return null;
    if (v == null || v === 0) return { background: "#FFFFFF", color: "#55606A" };
    const i = Math.min(4, Math.floor((v / max) * 4.999));
    return { background: SHADES[i]!, color: i >= 3 ? "#FFFFFF" : "#0F1A1C" };
  };
  const counts = report.areas.reduce<Partial<Record<AreaAction, number>>>((m, a) => ({ ...m, [a.action]: (m[a.action] ?? 0) + 1 }), {});
  const shapes: AreaShape[] = report.areas
    .map((a) => {
      const b = data.boundaries.get(a.code);
      if (!b?.geojson) return null;
      const st = shade(a);
      return { code: a.code, geojson: b.geojson, fill: st ? st.background : AREA_STYLE[a.action].fill, untapped: !st && a.action === "untapped", label: valueOf(a) };
    })
    .filter(Boolean) as AreaShape[];
  const located = raw.leads_total - raw.no_location;
  const showAll = sp.areas === "all";

  return (
    <div className="flex flex-col gap-4">
      {report.waste && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-sg-leak bg-sg-leak-tint px-5 py-4">
          <div className="min-w-0 flex-[1_1_420px]">
            <p className="m-0 text-lg">
              <strong>{Math.round(report.waste.share * 100)}% of ad spend ({money(report.waste.cents)})</strong> went to {report.waste.n} area{report.waste.n === 1 ? "" : "s"} that brought no {unit} in this period.
            </p>
            <p className="mt-1 text-xs text-sg-leak-text">Google Ads spend by user location · {unit === "customers" ? "booked customers you marked or your booking tool sent" : "real leads (no outcomes marked yet)"}</p>
          </div>
          <DraftShiftButton siteId={site.id} query={qs} primary label="Shift the budget (preview)" />
        </section>
      )}
      {!report.ready && raw.spend_synced && (
        <section className="rounded-card border border-sg-line bg-sg-surface px-5 py-4">
          <p className="m-0 font-semibold">Not enough customers to judge your areas yet</p>
          <p className="mt-1 text-sm text-sg-ink-2">
            Sigmere can place {report.totalCustomers === 0 ? "no" : `only ${report.totalCustomers}`} {unit} on the map in this period (it needs {MIN_LOCATED_CUSTOMERS}). Until then every area shows Hold, because &ldquo;no {unit} seen&rdquo; could just mean &ldquo;not measured&rdquo;, and cutting a good area would lose real business.
            {raw.leads_total === 0 ? " Check that the tag sees your calls, forms and bookings (Site health › Tracking), or add offline customers in Customers." : " Asking for a postal code on your form helps."}
          </p>
        </section>
      )}
      {!raw.spend_synced && (
        <p className="rounded-control bg-sg-line-soft px-3 py-2 text-sm text-sg-ink-2">
          No spend by area yet: connect Google Ads in Settings › Connections. Until then the map shows visits and {unit} only, so every area is Hold or Untapped.
        </p>
      )}

      <section aria-labelledby="map-h" className="rounded-card border border-sg-line bg-sg-surface p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="map-h" className="text-base font-semibold">Your areas</h2>
          <div role="group" aria-label="Colour the map by" className="flex flex-wrap gap-1">
            {METRICS.map((m) => (
              <Link key={m.key} href={href({ metric: m.key })} scroll={false} aria-current={metric === m.key ? "true" : undefined}
                className={`inline-flex min-h-11 items-center rounded-control border px-3 text-sm ${metric === m.key ? "border-sg-signal bg-sg-signal-tint font-semibold text-sg-signal-deep" : "border-sg-line text-sg-ink-2 hover:border-sg-ink-2"}`}>
                {m.label}
              </Link>
            ))}
          </div>
        </div>
        {metric === "looking" && <p className="mb-3 text-sm text-sg-ink-2">People looking (monthly searches per area) needs Google Ads Keyword Planner, which arrives with the Google Ads connection. Showing &ldquo;—&rdquo; until then.</p>}
        {shapes.length ? (
          <AreaMap shapes={shapes} selected={sel.code} hrefs={hrefs} />
        ) : (
          <p className="mb-3 text-xs text-sg-muted">Map shapes for these postal areas aren&apos;t loaded yet, so they show as tiles. Same colours, same numbers.</p>
        )}
        <div className={shapes.length ? "mt-4" : ""}>
          <AreaTiles areas={report.areas} selected={sel.code} hrefFor={(c) => hrefs[c]!} value={valueOf} styleFor={shade} link={L} />
        </div>
        <div className="mt-4">
          {metric === "gap" ? <AreaLegend counts={counts} /> : <p className="text-sm text-sg-ink-2">Darker green = more {METRICS.find((m) => m.key === metric)!.label.toLowerCase()}. White = none.</p>}
        </div>
      </section>

      <AreaDetail site={site} sp={sp} a={sel} data={data} unit={unit} money={money} qs={qs} />

      <section aria-labelledby="all-h" className="rounded-card border border-sg-line bg-sg-surface p-5">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="all-h" className="text-base font-semibold">All areas</h2>
          <a href={withFilters(`/api/sites/${site.id}/areas?format=csv`, sp)} download className="inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">Export CSV</a>
        </div>
        <Table head={["Area", "Spend", "Visits", unit === "customers" ? "Customers" : "Leads", "Cost each", "Gap", "Where they drop off", "Action"]} caption="All areas, most money at stake first">
          {report.areas.filter((a, i) => showAll || i < ROW_CAP || a.code === sel.code).map((a) => {
            const d = data.drops.get(a.code);
            return (
              <tr key={a.code} className={a.code === sel.code ? "bg-sg-paper" : ""}>
                <Td first><Link href={hrefs[a.code]!} scroll={false} className="font-mono font-semibold underline-offset-4 hover:underline">{a.code}</Link>{data.boundaries.get(a.code)?.name ? <div className="text-xs text-sg-muted">{data.boundaries.get(a.code)!.name}</div> : null}</Td>
                <Td>{a.cents ? `${money(a.cents)}${a.est ? " est." : ""}` : "$0"}</Td>
                <Td>{a.visits.toLocaleString("en-CA")}</Td>
                <Td>{a.customers}</Td>
                <Td>{a.costEach != null ? money(a.costEach) : "—"}</Td>
                <Td>{a.cents || a.customers ? `${a.gap > 0 ? "+" : ""}${a.gap.toFixed(1)} pts` : "—"}</Td>
                <Td first>{d ? `${cap(d.where)} · −${d.lost}${d.monthlyCents ? ` · ~${money(d.monthlyCents)}` : ""}` : a.visits < MIN_AREA_VISITS ? <span className="text-sg-muted">Not enough visits yet</span> : "—"}</Td>
                <Td first><ActionBadge action={a.action} />{a.thin && a.action === "hold" && a.cents > 0 ? <div className="text-xs text-sg-muted">Not enough visits yet</div> : null}</Td>
              </tr>
            );
          })}
        </Table>
        {!showAll && report.areas.length > ROW_CAP && (
          <Link href={href({ areas: "all" })} scroll={false} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">Show all {report.areas.length} areas</Link>
        )}
        <div className="mt-4 flex flex-col gap-1 text-xs text-sg-muted">
          <p>Spend: Google Ads geographic view by postal code (where the person was). Meta doesn&apos;t report spend by postal code; when campaigns are split by area, that spend is shared out and marked &ldquo;est.&rdquo;</p>
          <p>
            Where {unit} are from, in this order: the booking tool or CRM record, the postal code on the form, then the tag&apos;s approximate location.
            {located > 0 && ` This period: ${Object.entries(raw.by_method).map(([k, n]) => `${n} from ${METHOD[k] ?? k}`).join(", ")}.`}
          </p>
          {raw.no_location > 0 && (
            <p>{raw.no_location} {raw.no_location === 1 ? "customer" : "customers"} ({Math.round((raw.no_location / Math.max(1, raw.leads_total)) * 100)}%) had no postal code and aren&apos;t on the map. Making postal code required on your form fixes this.</p>
          )}
          <p>Gap = the area&apos;s share of ad spend minus its share of {unit}, in percentage points. Cut = over {money(Math.round((15_000 * range.days) / 30))} spent and no {unit}; Reduce = gap over +3; Boost = gap under −3 with at least one {unit === "customers" ? "customer" : "lead"}; Untapped = no spend but {MIN_AREA_VISITS}+ visits. Areas under {MIN_AREA_VISITS} visits don&apos;t get Reduce or Boost.</p>
        </div>
      </section>
    </div>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

async function AreaDetail({ site, sp, a, data, unit, money, qs }: { site: SiteDetail; sp: SP; a: Area; data: AreasData; unit: string; money: (c: number) => string; qs: string }) {
  const b = data.boundaries.get(a.code);
  const { range, pf } = pageFilters(sp);
  const place = { industry: site.industry, city: site.city, region: site.region, country: site.country };
  let flow: Dropoff | null = null;
  if (a.visits >= MIN_AREA_VISITS) {
    const base = await journeyData(site, range, pf, "visited").catch(() => null);
    flow = base ? await sliceDropoff(site, range, { ...pf, area: a.code }, base).catch(() => null) : null;
  }
  const bench = await benchmarksFor(place).catch(() => []);
  const cpc = pickBenchmark(bench, "cpc", place);
  const comp = pickBenchmark(bench, "competitors", place);
  const change = areaChange(a);
  const facts: [string, string][] = [
    ["Spend", a.cents ? `${money(a.cents)}${a.est ? " est." : ""}` : "$0"],
    ["Clicks", a.clicks.toLocaleString("en-CA")],
    ["Visits", a.visits.toLocaleString("en-CA")],
    [unit === "customers" ? "Customers" : "Leads", String(a.customers)],
    ["Cost each", a.costEach != null ? money(a.costEach) : "—"],
    ["Gap", a.cents || a.customers ? `${a.gap > 0 ? "+" : ""}${a.gap.toFixed(1)} pts` : "—"],
  ];
  const jm = withFilters(`/${site.id}/journey-map?area=${a.code}`, sp);
  return (
    <section aria-labelledby="area-h" className="grid gap-4 rounded-card border border-sg-line bg-sg-surface p-5 lg:grid-cols-[1fr_1fr]">
      <div className="flex flex-col gap-4">
        <header className="flex flex-wrap items-center gap-3">
          <h2 id="area-h" className="font-display text-2xl font-semibold">{a.code}</h2>
          <span className="text-sg-ink-2">{b?.name ?? "—"}</span>
          <ActionBadge action={a.action} />
        </header>
        <p className="-mt-2 text-sm text-sg-muted">Drive time: — (not available yet) · {AREA_ACTIONS[a.action].words}</p>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {facts.map(([k, v]) => <div key={k}><dt className="text-xs text-sg-muted">{k}</dt><dd className="font-display text-xl font-semibold">{v}</dd></div>)}
        </dl>
        <ShareBars spend={a.spendShare} customers={a.custShare} unit={unit} />
        <div>
          <h3 className="mb-1 text-sm font-semibold">Context</h3>
          <ul className="flex flex-col gap-1 text-sm text-sg-ink-2">
            <li>Households: {b?.households != null ? b.households.toLocaleString("en-CA") : "—"}{b?.households != null ? ` · median income ${b.median_income_cents != null ? money(b.median_income_cents) : "—"} · ${b.source ?? "Statistics Canada"}${b.as_of ? `, ${b.as_of.slice(0, 4)}` : ""}` : " (Statistics Canada data not loaded yet)"}</li>
            <li>Local cost per click: {cpc ? `${formatBenchmark(cpc, site.currency)} · ${benchmarkSource(cpc)}` : "— (not enough data for your area yet)"}</li>
            <li>Competitors nearby: {comp ? `${formatBenchmark(comp, site.currency)} · ${benchmarkSource(comp)}` : "—"}</li>
          </ul>
        </div>
      </div>
      <div className="flex flex-col gap-4">
        <div>
          <h3 className="mb-2 text-sm font-semibold">Journey Map for this area</h3>
          {flow && flow.total ? <MiniFlow data={flow} /> : <p className="text-sm text-sg-ink-2">{a.visits < MIN_AREA_VISITS ? `Not enough visits yet (${a.visits} of ${MIN_AREA_VISITS}).` : "No visits from this area in this period."}</p>}
          <Link href={jm} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">Open Journey Map for {a.code}</Link>
        </div>
        {change && (
          <div className="rounded-control border border-sg-line p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-sg-muted">Suggested change (preview)</p>
            <p className="mt-1">{change}.</p>
            <p className="mt-1 text-xs text-sg-muted">Drafted for your approval in the Fix list. Nothing changes in your ad account from here.</p>
            <div className="mt-2"><DraftShiftButton siteId={site.id} query={qs} code={a.code} label="Add to Fix list" /></div>
          </div>
        )}
        <Link href={withFilters(`/${site.id}/journey-map?area=${a.code}&deep=1#deep`, sp)} className="inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">Go deeper on {a.code}</Link>
      </div>
    </section>
  );
}
