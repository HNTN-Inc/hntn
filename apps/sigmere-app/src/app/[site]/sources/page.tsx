import { notFound } from "next/navigation";
import { Card, fmtMoney } from "@hntn/sigmere-ui";
import { channelLabel, costPer, parseRange, SPEND_CHANNEL } from "@hntn/sigmere";
import { siteDetail } from "@/lib/site-detail";
import { sourcesReport } from "@/lib/report";
import { Bars, Empty, Locked, PageTitle, Table, Td } from "@/components/report";

export const dynamic = "force-dynamic";

export default async function SourcesPage({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { site: siteId } = await params;
  const site = await siteDetail(siteId);
  if (!site) notFound();
  const range = parseRange(await searchParams);
  const r = await sourcesReport(siteId, range);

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
      <PageTitle title="Sources" sub={`Last ${range.days} days · where visits and leads come from, worked out by the Sigmere tag (no tracking links needed)`} />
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
          Cost columns need ad spend: enter it monthly in Settings, or connect Google Ads (next phase). Booked and won need outcomes marked in Leads. Return on ad spend uses real Won $ only.
        </p>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Locked title="Truth gap: what platforms claim vs real leads" unlock="Connect Google Ads to compare the conversions Google reports with the leads Sigmere actually saw, and why they differ." />
        <Locked title="Keywords and search terms" unlock="Connect Google Ads to see which searches brought leads and which only cost money." />
      </div>

      <Card title="AI assistants" source="Sigmere tag" className="mt-4">
        {r.ai_assistants.length ? (
          <Bars rows={r.ai_assistants.map((a) => ({ label: a.platform, n: a.visits, sub: "visits" }))} />
        ) : (
          <p className="text-sm text-sg-ink-2">No visits from ChatGPT, Perplexity, Gemini or Copilot in this period. When people find you through AI answers, they show here.</p>
        )}
      </Card>
    </>
  );
}
