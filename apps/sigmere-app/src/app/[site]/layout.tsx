import { Suspense } from "react";
import { notFound } from "next/navigation";
import { isDemoMode } from "@hntn/core";
import { industryByKey } from "@hntn/sigmere";
import { ExamplePill, Logo, StatusDot } from "@hntn/sigmere-ui";
import Link from "next/link";
import { badgeText, type Scorecard } from "@hntn/sigmere/accuracy";
import { brandFor, type WhiteLabel } from "@hntn/sigmere/integration";
import { supabaseServer } from "@hntn/core/supabase/server";
import { mySites } from "@/lib/sites";
import { SideNav } from "@/components/SideNav";
import { SiteSwitcher, TopControls } from "@/components/TopControls";

export const dynamic = "force-dynamic";

function tagStatus(status: string, last: string | null) {
  if (status === "live") return { tone: "ok" as const, label: "Tag live" };
  if (status === "silent") return { tone: "bad" as const, label: "Tag silent" };
  if (!last) return { tone: "off" as const, label: "Waiting for your tag" };
  return { tone: "warn" as const, label: "Tag paused" };
}

export default async function SiteLayout({ children, params }: { children: React.ReactNode; params: Promise<{ site: string }> }) {
  const { site: siteId } = await params;
  const sites = await mySites();
  const site = sites.find((s) => s.id === siteId);
  if (!site) notFound();
  const tag = tagStatus(site.status, site.last_heartbeat_at);
  const db = await supabaseServer();
  const [{ data: acc }, { data: agencyInfo }, { count: agencies }] = await Promise.all([
    db.from("accuracy_days").select("metrics").eq("site_id", site.id).order("day", { ascending: false }).limit(1).maybeSingle(),
    db.rpc("workspace_agency", { p_ws: site.workspace_id }),
    db.from("workspaces").select("id", { count: "exact", head: true }).eq("kind", "agency"),
  ]);
  // white-label: the client's agency brand, only when the agency switched it on
  const brand = brandFor((agencyInfo as { white_label: Partial<WhiteLabel> | null } | null)?.white_label);
  const accuracy = badgeText(site.accuracy_state, (acc?.metrics as Scorecard | undefined) ?? null);
  const accTone = site.accuracy_state === "accurate" ? "text-sg-signal-deep bg-sg-signal-tint" : site.accuracy_state === "degraded" ? "text-sg-leak-text bg-sg-leak-tint" : "text-sg-ink-2 bg-sg-line-soft";

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="hidden border-r border-sg-line bg-sg-surface lg:flex lg:flex-col">
        <div className="p-5">
          {brand.enabled ? <BrandMark brand={brand} /> : <Logo height={24} />}
        </div>
        {(agencies ?? 0) > 0 && <a href="/agency" className="mx-3 mb-2 flex min-h-11 items-center rounded-control px-3 text-sm font-medium text-sg-signal-deep hover:bg-sg-line-soft">← All clients</a>}
        <div className="px-3">
          <SiteSwitcher sites={sites.map((s) => ({ id: s.id, domain: s.domain }))} current={site.id} />
        </div>
        <SideNav siteId={site.id} />
        <a href={`/${site.id}/install`} className="mt-auto block border-t border-sg-line-soft p-4 hover:bg-sg-line-soft"><StatusDot tone={tag.tone} label={tag.label} /></a>
      </aside>
      <div className="min-w-0">
        <header className="flex flex-wrap items-center gap-3 border-b border-sg-line bg-sg-surface px-4 py-3 lg:px-8">
          <div className="min-w-0">
            <div className="truncate font-semibold">{site.domain}</div>
            <div className="text-sm text-sg-muted">
              {[site.industry ? (industryByKey(site.industry)?.label ?? site.industry) : "Business type not set", site.city].filter(Boolean).join(" · ")}
            </div>
          </div>
          <Link href={`/${site.id}/tracking#accuracy`} className={`rounded-full px-3 py-1 text-sm font-medium ${accTone}`} title="How sure Sigmere is that every lead is counted">{accuracy}</Link>
          {isDemoMode() && <ExamplePill />}
          <Suspense><TopControls /></Suspense>
          <form action="/auth/signout" method="post" className="ml-auto">
            <button className="min-h-11 px-3 text-sm text-sg-ink-2 underline-offset-4 hover:underline">Sign out</button>
          </form>
        </header>
        <div className="px-4 pb-24 pt-6 lg:px-8 lg:pb-8">{children}</div>
        <div className="fixed inset-x-0 bottom-0 border-t border-sg-line bg-sg-surface lg:hidden">
          <SideNav siteId={site.id} compact />
        </div>
      </div>
    </div>
  );
}

/** The agency's logo, or its name in its accent colour. */
function BrandMark({ brand }: { brand: WhiteLabel }) {
  // eslint-disable-next-line @next/next/no-img-element
  if (brand.logo_url) return <img src={brand.logo_url} alt={brand.name} style={{ height: 24, width: "auto" }} />;
  return <span className="font-display text-lg font-semibold" style={brand.colors.accent ? { color: brand.colors.accent } : undefined}>{brand.product_names.app}</span>;
}
