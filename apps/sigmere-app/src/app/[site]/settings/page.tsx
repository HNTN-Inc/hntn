import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, fmtMoney } from "@hntn/sigmere-ui";
import { industryByKey, SPEND_PLATFORMS } from "@hntn/sigmere";
import { supabaseServer } from "@hntn/core/supabase/server";
import { siteDetail, snippetFor } from "@/lib/site-detail";
import { Locked, PageTitle } from "@/components/report";
import { AllowedDomainsForm, CrossDomainForm, LeaveAgency, SpendForm, UnverifiedQueue } from "./client";

export const dynamic = "force-dynamic";

export default async function SettingsPage({ params }: { params: Promise<{ site: string }> }) {
  const { site: siteId } = await params;
  const site = await siteDetail(siteId);
  if (!site) notFound();
  const db = await supabaseServer();

  const now = new Date();
  const months = [0, 1, 2, 3].map((i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    return { value: d.toISOString().slice(0, 10), label: d.toLocaleDateString("en-CA", { month: "long", year: "numeric", timeZone: "UTC" }) };
  });
  const { data: agency } = (await db.rpc("workspace_agency", { p_ws: site.workspace_id })) as { data: { id: string; name: string } | null };
  const { data: queue } = await db.from("unverified_domains").select("hostname, hits, last_seen, example_path").eq("site_id", siteId).eq("status", "pending").order("last_seen", { ascending: false });
  const { data: spend } = await db.from("manual_spend").select("month, platform, amount_cents").eq("site_id", siteId).gte("month", months[3]!.value);
  const existing: Record<string, Record<string, number>> = {};
  for (const r of spend ?? []) (existing[r.month as string] ??= {})[r.platform as string] = r.amount_cents as number;

  const p = site.business_profile as { name?: { value: string } };
  const facts: [string, string][] = [
    ["Business", p.name?.value ?? "—"],
    ["Business type", site.industry ? industryByKey(site.industry)?.label ?? site.industry : "—"],
    ["Area", [site.city, site.region].filter(Boolean).join(", ") || "—"],
    ["Value of a new client", site.avg_client_value_cents ? `${fmtMoney(site.avg_client_value_cents, site.currency)} · ${site.value_source === "owner" ? "est. · your value" : site.value_source ?? ""}` : "—"],
  ];

  return (
    <>
      <PageTitle title="Settings" sub={site.domain} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Business profile" source="Read from your site, edited by you">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            {facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-sg-muted">{k}</dt><dd>{v}</dd></div>)}
          </dl>
          <Link href={`/start/${siteId}/business`} className="mt-3 inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">Edit business facts</Link>
        </Card>

        <Card title="Ad spend" source="You enter it · synced Google Ads spend replaces it">
          <p className="mb-3 text-sm text-sg-ink-2">What you spent on ads each month. Sigmere spreads it over the days of the month to work out cost per lead and per booked job.</p>
          <SpendForm siteId={siteId} months={months} platforms={SPEND_PLATFORMS.map((x) => ({ key: x.key, label: x.label }))} existing={existing} />
        </Card>

        <Card title="Tag" className="lg:col-span-2">
          <code className="block break-all rounded-control border border-sg-line bg-sg-line-soft px-3 py-2 font-mono text-xs">{snippetFor(site.site_key)}</code>
          <Link href={`/${siteId}/install`} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">Install guide</Link>
          {(queue ?? []).length > 0 && <div id="unverified" className="mt-3 rounded-control bg-sg-leak-tint p-3"><UnverifiedQueue siteId={siteId} rows={queue ?? []} /></div>}
          <div className="mt-3 grid gap-4 border-t border-sg-line-soft pt-3 lg:grid-cols-2">
            <AllowedDomainsForm siteId={siteId} domains={site.allowed_origins ?? []} main={site.domain.replace(/^www\./, "")} />
            <CrossDomainForm siteId={siteId} domains={site.cross_domains ?? []} />
          </div>
          <p className="mt-2 text-xs text-sg-muted">One tag per business. A separate business or brand gets its own site and tag.</p>
        </Card>

        <Card title="Connections">
          <p className="text-sm text-sg-ink-2">Google Ads, GoHighLevel and one-tap outcome emails.</p>
          <Link href={`/${siteId}/connections`} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">See connections</Link>
        </Card>
        <Card title="Developers & integrations">
          <p className="text-sm text-sg-ink-2">API keys, webhooks and apps connected to this workspace (for example your agency&apos;s tools).</p>
          <Link href={`/developers/${site.workspace_id}`} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">Open Developers</Link>
        </Card>
        <Card title="Agency">
          {agency ? (
            <><p className="text-sm text-sg-ink-2">Managed by <strong>{agency.name}</strong>. Their team can see and work on this workspace.</p>
            <LeaveAgency siteId={siteId} agency={agency.name} />
          </>
          ) : (
            <p className="text-sm text-sg-ink-2">Not part of an agency. If you run one, <Link href="/agency" className="font-medium text-sg-signal-deep underline underline-offset-4">set up your agency workspace</Link> and bring this business in.</p>
          )}
        </Card>
        <Locked title="Team, reports and data export" unlock="Team roles, client links and CSV export arrive with the agency and reports phase." />
      </div>
    </>
  );
}
