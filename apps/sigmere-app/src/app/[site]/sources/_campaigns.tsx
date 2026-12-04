import Link from "next/link";
import { Card, fmtMoney } from "@hntn/sigmere-ui";
import { withFilters, type Drop } from "@hntn/sigmere";
import { supabaseServer } from "@hntn/core/supabase/server";
import type { SiteDetail } from "@/lib/site-detail";
import { pageFilters } from "@/lib/filters";
import { journeyData, sliceDropoff } from "@/lib/journey";
import { Table, Td } from "@/components/report";

type SP = Record<string, string | undefined>;
interface CampaignRow { platform: string; id: string; name: string | null; cents: number; clicks: number; conv: number; leads: number; booked: number; won: number; won_cents: number | null }
const PLATFORM: Record<string, string> = { google_ads: "Google Ads", meta: "Meta", meta_ads: "Meta", microsoft_ads: "Microsoft Ads", bing: "Microsoft Ads" };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Campaigns: what the platform says next to real customers, and where each campaign's visitors drop off. */
export async function CampaignsTable({ site, sp, outcomesKnown }: { site: SiteDetail; sp: SP; outcomesKnown: boolean }) {
  const { range, pf } = pageFilters(sp);
  const db = await supabaseServer();
  const { data, error } = await db.rpc("report_campaigns", { p_site: site.id, p_from: range.from.toISOString(), p_to: range.to.toISOString(), p_f: pf });
  const money = (c: number | null) => (c == null ? "—" : fmtMoney(c, site.currency));
  if (error) {
    return <Card title="Campaigns" className="mt-4"><p className="text-sg-ink-2">Couldn&apos;t load campaigns. Try again in a minute.</p></Card>;
  }
  const rows = (data ?? []) as CampaignRow[];
  const drops = new Map<string, Drop | null>();
  const top = rows.filter((r) => r.clicks > 0).slice(0, 6);
  if (top.length) {
    const base = await journeyData(site, range, pf, "visited").catch(() => null);
    if (base) {
      const res = await Promise.all(top.map((r) => sliceDropoff(site, range, { ...pf, camp: r.id }, base).catch(() => null)));
      top.forEach((r, i) => {
        const d = res[i];
        drops.set(r.id, d && d.costliest !== null ? d.drops[d.costliest] ?? null : null);
      });
    }
  }
  const real = (r: CampaignRow) => (outcomesKnown ? r.booked : r.leads);
  return (
    <Card title="Campaigns" source="Google Ads / Meta (synced) · Sigmere tag" className="mt-4">
      {rows.length ? (<>
        <Table head={["Campaign", "Spend", "Platform says", outcomesKnown ? "Real customers" : "Real leads", "Cost each", "Biggest drop-off"]} caption="Campaigns, most spend first">
          {rows.slice(0, sp.campaigns === "all" ? rows.length : 25).map((r) => {
            const d = drops.get(r.id);
            const n = real(r);
            return (
              <tr key={`${r.platform}:${r.id}`}>
                <Td first><div className="font-medium">{r.name ?? r.id}</div><div className="text-xs text-sg-muted">{PLATFORM[r.platform] ?? r.platform}</div></Td>
                <Td>{money(r.cents)}</Td>
                <Td>{Math.round(r.conv)}</Td>
                <Td>{n}</Td>
                <Td>{n ? money(Math.round(r.cents / n)) : "—"}</Td>
                <Td first>
                  {d ? <span>{cap(d.where)} · −{d.lost}{d.monthlyCents ? ` · ~${money(d.monthlyCents)}/mo` : ""}</span> : <span className="text-sg-muted">{drops.has(r.id) ? "Not enough visits yet" : "—"}</span>}
                  {r.clicks > 0 && (
                    <div><Link href={withFilters(`/${site.id}/journey-map?camp=${encodeURIComponent(r.id)}`, sp)} className="inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">Why isn&apos;t it converting? →</Link></div>
                  )}
                </Td>
              </tr>
            );
          })}
        </Table>
        {sp.campaigns !== "all" && rows.length > 25 && (
          <Link href={withFilters(`/${site.id}/sources?tab=campaigns&campaigns=all`, sp)} scroll={false} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">Show all {rows.length} campaigns</Link>
        )}
      </>) : (
        <p className="text-sm text-sg-ink-2">No campaign spend in this period.</p>
      )}
      <p className="mt-3 text-xs text-sg-muted">
        Platform says = conversions the ad platform counted. {outcomesKnown ? "Real customers = booked jobs from that campaign (you marked them, or your booking tool sent them)." : "Real leads = calls, forms and bookings Sigmere saw (no spam or duplicates). Mark outcomes in Customers to see real customers."} Drop-off: the step where most of that campaign&apos;s visitors left, last {range.days} days.
      </p>
    </Card>
  );
}
