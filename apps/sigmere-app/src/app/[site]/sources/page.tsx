import { notFound } from "next/navigation";
import { Card, fmtMoney } from "@hntn/sigmere-ui";
import { channelLabel, costPer, hasSegment, rangeLabel, SPEND_CHANNEL } from "@hntn/sigmere";
import { supabaseServer } from "@hntn/core/supabase/server";
import { siteDetail } from "@/lib/site-detail";
import { sourcesReport } from "@/lib/report";
import { Bars, Empty, Locked, Table, Td } from "@/components/report";
import { FilterNote, PageHeader } from "@/components/PageHeader";
import { pageFilters } from "@/lib/filters";
import { tabOf } from "@/lib/nav";
import { AreaMapTab } from "./_map";
import { CampaignsTable } from "./_campaigns";

export const dynamic = "force-dynamic";

interface AdsReport {
  synced: boolean; spend_cents: number; clicks: number; platform_conversions: number;
  leads: number; leads_with_click: number; booked: number; won: number;
  keywords: { keyword: string; cents: number | null; clicks: number | null; conv: number | null; leads: number; booked: number }[];
  wasted_terms: { search_term: string; keyword: string | null; cents: number; clicks: number }[];
  top_terms: { search_term: string; keyword: string | null; cents: number; clicks: number; conv: number }[];
}

export default async function SourcesPage({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { site: siteId } = await params;
  const site = await siteDetail(siteId);
  if (!site) notFound();
  const sp = await searchParams;
  const { f, range, pf } = pageFilters(sp);
  const tab = tabOf("sources", sp.tab);
  const db = await supabaseServer();
  const [r, { data: adsData }] = await Promise.all([
    sourcesReport(siteId, range, pf),
    db.rpc("report_ads", { p_site: siteId, p_from: range.from.toISOString(), p_to: range.to.toISOString() }),
  ]);
  const ads = adsData as AdsReport | null;
  // A site whose tag has never been seen has no "real leads" to compare: show "—", never 0.
  const tagSeen = site.status !== "waiting_for_tag";

  // Entered monthly spend, mapped to the channel it pays for.
  const spendBy = new Map<string, number>();
  for (const [platform, cents] of Object.entries(r.spend)) {
    const ch = SPEND_CHANNEL[platform];
    if (ch) spendBy.set(ch, (spendBy.get(ch) ?? 0) + cents);
  }
  const anyOutcomes = r.channels.some((c) => c.booked > 0 || c.won > 0);
  const m = (c: number | null) => (c == null ? "—" : fmtMoney(c, site.currency));

  return (
    <>
      <PageHeader siteId={siteId} title="Sources" sub={`${rangeLabel(f)} · where visits and customers come from, worked out by the Sigmere tag (no tracking links needed)`} page="sources" tab={tab} sp={sp} />
      {tab === "channels" && (<>
      <Card title="Channels" source="Sigmere tag · spend you entered">
        {r.channels.length === 0 ? (
          <Empty title="No visits in this period yet" />
        ) : (
          <Table head={["Source", "Visits", "Leads", "Booked", "Won", "Cost per lead", "Cost per booked job", "Return on ad spend"]} caption="Channels">
            {r.channels.map((c) => {
              const spend = spendBy.get(c.channel) ?? null;
              const roas = spend && c.won_cents ? (c.won_cents / spend).toFixed(1) + "×" : "—";
              return (
                <tr key={c.channel}>
                  <Td first>{channelLabel(c.channel)}</Td>
                  <Td>{c.visits.toLocaleString("en-CA")}</Td>
                  <Td>{c.leads}</Td>
                  <Td>{anyOutcomes ? c.booked : "—"}</Td>
                  <Td>{c.won_cents ? fmtMoney(c.won_cents, site.currency) : anyOutcomes ? c.won : "—"}</Td>
                  <Td>{m(costPer(spend, c.leads))}</Td>
                  <Td>{anyOutcomes ? m(costPer(spend, c.booked)) : "—"}</Td>
                  <Td>{roas}</Td>
                </tr>
              );
            })}
          </Table>
        )}
        <p className="mt-3 text-xs text-sg-muted">
          Cost columns use synced Google Ads spend when connected, otherwise the monthly spend you entered in Settings. Booked and won need outcomes marked in Customers. Return on ad spend uses real Won $ only.
        </p>
        <FilterNote sp={sp} kind="spend" />
      </Card>
      <Card title="AI assistants" source="Sigmere tag" className="mt-4">
        {r.ai_assistants.length ? (
          <Bars rows={r.ai_assistants.map((a) => ({ label: a.platform, n: a.visits, sub: "visits" }))} />
        ) : (
          <p className="text-sm text-sg-ink-2">No visits from ChatGPT, Perplexity, Gemini or Copilot in this period. When people find you through AI answers, they show here.</p>
        )}
      </Card>
      </>)}
      {(tab === "campaigns" || tab === "search") && hasSegment(f) && ads?.synced && (
        <p className="mb-4 rounded-control bg-sg-line-soft px-3 py-2 text-sm text-sg-ink-2">Google Ads reports below cover all of the account for these dates; the traffic and page filters don&apos;t apply to them yet.</p>
      )}

      {tab === "map" && <AreaMapTab site={site} sp={sp} />}
      {(tab === "campaigns" || tab === "search") && (ads?.synced ? (
        <>
          <div className={tab === "campaigns" ? "grid gap-4 lg:grid-cols-2" : "hidden"}>
            <Card title="Truth gap: Google's count vs real leads" source="Google Ads (synced) · Sigmere tag">
              <dl className="grid grid-cols-3 gap-3">
                <div><dt className="text-sm text-sg-muted">Google says</dt><dd className="font-display text-3xl font-semibold">{Math.round(ads.platform_conversions)}</dd><dd className="text-xs text-sg-muted">conversions</dd></div>
                <div><dt className="text-sm text-sg-muted">Real leads</dt><dd className="font-display text-3xl font-semibold">{tagSeen ? ads.leads : "—"}</dd><dd className="text-xs text-sg-muted">calls, forms, bookings</dd></div>
                <div><dt className="text-sm text-sg-muted">Booked</dt><dd className="font-display text-3xl font-semibold">{anyOutcomes ? ads.booked : "—"}</dd><dd className="text-xs text-sg-muted">{anyOutcomes ? "jobs" : "mark outcomes in Customers"}</dd></div>
              </dl>
              <p className="mt-3 text-sm text-sg-ink-2">{tagSeen ? gapWhy(ads) : "Sigmere's tag isn't on this site yet, so it can't see the real leads. Google's number is shown for reference only until the tag is installed."}</p>
              <p className="mt-1 text-xs text-sg-muted">Spend {fmtMoney(ads.spend_cents, site.currency)} · {ads.clicks.toLocaleString("en-CA")} clicks. Real leads exclude spam, duplicates and tests.</p>
            </Card>
          </div>
          {tab === "campaigns" && <CampaignsTable site={site} sp={sp} outcomesKnown={anyOutcomes} />}
          <div className={tab === "search" ? "grid gap-4 lg:grid-cols-2" : "hidden"}>
            <Card title="Keywords" source="Google Ads · leads matched by ad click">
              {ads.keywords.length ? (
                <Table head={["Keyword", "Spend", "Clicks", "Google conv.", "Real leads", "Booked"]} caption="Keywords">
                  {ads.keywords.map((k) => (
                    <tr key={k.keyword}><Td first>{k.keyword}</Td><Td>{m(k.cents)}</Td><Td>{k.clicks ?? "—"}</Td><Td>{k.conv == null ? "—" : Math.round(k.conv)}</Td><Td>{k.leads}</Td><Td>{anyOutcomes ? k.booked : "—"}</Td></tr>
                  ))}
                </Table>
              ) : <p className="text-sm text-sg-ink-2">No search keywords with clicks in this period.</p>}
            </Card>
          </div>
          <div className={tab === "search" ? "mt-4 grid gap-4 lg:grid-cols-2" : "hidden"}>
            <Card title="Searches that cost money and brought nothing" source="Google Ads search terms">
              {ads.wasted_terms.length ? (
                <Table head={["Search", "Spend", "Clicks"]} caption="Search terms with no conversions">
                  {ads.wasted_terms.map((t) => <tr key={t.search_term}><Td first>{t.search_term}</Td><Td>{m(t.cents)}</Td><Td>{t.clicks}</Td></tr>)}
                </Table>
              ) : <p className="text-sm text-sg-ink-2">None in this period.</p>}
              <p className="mt-3 text-xs text-sg-muted">Recommendation: block the ones that don't match what you sell. One-tap blocking (with your approval and an undo) comes with AI changes.</p>
            </Card>
            <Card title="Searches that brought conversions" source="Google Ads search terms">
              {ads.top_terms.length ? (
                <Table head={["Search", "Spend", "Conv."]} caption="Search terms with conversions">
                  {ads.top_terms.map((t) => <tr key={t.search_term}><Td first>{t.search_term}</Td><Td>{m(t.cents)}</Td><Td>{Math.round(t.conv)}</Td></tr>)}
                </Table>
              ) : <p className="text-sm text-sg-ink-2">None in this period.</p>}
            </Card>
          </div>
        </>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {tab === "campaigns" && <Locked title="Platform says vs real customers" unlock="Connect Google Ads (Settings → Connections) to compare the conversions Google reports with the leads Sigmere actually saw, and why they differ." />}
          {tab === "search" && <Locked title="Keywords and search terms" unlock="Connect Google Ads to see which searches brought leads and which only cost money." />}
        </div>
      ))}

    </>
  );
}

function gapWhy(a: AdsReport): string {
  const g = Math.round(a.platform_conversions);
  if (g === 0 && a.leads === 0) return "No conversions or leads from Google Ads in this period.";
  if (g > a.leads * 1.2) return `Google counts ${g - a.leads} more than really came in. Usual reasons: page views or button clicks set up as conversions, the same person counted twice, or spam forms counted.`;
  if (a.leads > g * 1.2) return `${a.leads - g} real leads that Google didn't count. Usual reasons: phone calls from the site that Google can't see, or forms without a conversion tag. Sending results back fixes this.`;
  return "Google's count is close to the real number.";
}
