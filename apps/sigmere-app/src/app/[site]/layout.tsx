import { Suspense } from "react";
import { notFound } from "next/navigation";
import { isDemoMode } from "@hntn/core";
import { industryByKey } from "@hntn/sigmere";
import { ExamplePill, Logo } from "@hntn/sigmere-ui";
import Link from "next/link";
import { badgeText, type Scorecard } from "@hntn/sigmere/accuracy";
import { brandFor, type WhiteLabel } from "@hntn/sigmere/integration";
import { supabaseServer } from "@hntn/core/supabase/server";
import { mySites } from "@/lib/sites";
import { navStats, needsYou } from "@/lib/report";
import { PhoneNav, SideNav } from "@/components/SideNav";
import { SiteSwitcher } from "@/components/TopControls";

export const dynamic = "force-dynamic";

function tagStatus(status: string, last: string | null) {
  if (status === "live") return { tone: "ok" as const, label: "Tag live" };
  if (status === "silent") return { tone: "bad" as const, label: "Tag silent" };
  if (!last) return { tone: "off" as const, label: "Waiting for your tag" };
  return { tone: "warn" as const, label: "Tag paused" };
}

function ago(iso: string | null): string | null {
  if (!iso) return null;
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (m < 1) return "seen just now";
  if (m < 60) return `seen ${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `seen ${h} h ago`;
  return `seen ${Math.round(h / 24)} days ago`;
}

export default async function SiteLayout({ children, params }: { children: React.ReactNode; params: Promise<{ site: string }> }) {
  const { site: siteId } = await params;
  const sites = await mySites();
  const site = sites.find((s) => s.id === siteId);
  if (!site) notFound();
  const tag = tagStatus(site.status, site.last_heartbeat_at);
  const db = await supabaseServer();
  const [{ data: acc }, { data: agencyInfo }, { count: agencies }, todo, stats, { data: check }] = await Promise.all([
    db.from("accuracy_days").select("metrics").eq("site_id", site.id).order("day", { ascending: false }).limit(1).maybeSingle(),
    db.rpc("workspace_agency", { p_ws: site.workspace_id }),
    db.from("workspaces").select("id", { count: "exact", head: true }).eq("kind", "agency"),
    needsYou(site.id).catch(() => []),
    navStats(site.id).catch(() => null),
    db.from("checks").select("check_problems(count)").eq("site_id", site.id).order("run_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  // white-label: the client's agency brand, only when the agency switched it on
  const brand = brandFor((agencyInfo as { white_label: Partial<WhiteLabel> | null } | null)?.white_label);
  const accuracy = badgeText(site.accuracy_state, (acc?.metrics as Scorecard | undefined) ?? null);
  const accTone = site.accuracy_state === "accurate" ? "text-sg-signal-deep bg-sg-signal-tint" : site.accuracy_state === "degraded" ? "text-sg-leak-text bg-sg-leak-tint" : "text-sg-ink-2 bg-sg-line-soft";
  const problems = ((check as { check_problems?: { count: number }[] } | null)?.check_problems?.[0]?.count ?? 0)
    + todo.filter((t) => t.kind === "alert" && t.href.includes("/site-health")).length
    + (stats?.unverified ?? 0);
  const badges = { fix: todo.length, health: problems };
  const consent = stats && stats.visits > 0 ? `${Math.round((stats.consented / stats.visits) * 100)}% of visits` : "—";
  const sub = [site.industry ? (industryByKey(site.industry)?.label ?? site.industry) : "Business type not set", site.city].filter(Boolean).join(" · ");
  const seen = site.status === "live" ? ago(site.last_heartbeat_at) : null;

  const status = (
    <a href={`/${site.id}/install`} className="block rounded-button bg-sg-night-2 p-3 text-[13px] leading-normal hover:bg-sg-night-line">
      <div className="flex items-center gap-2 font-medium text-white">
        <span aria-hidden className={`size-2 rounded-full ${tag.tone === "ok" ? "bg-sg-glow" : tag.tone === "bad" ? "bg-sg-danger" : tag.tone === "warn" ? "bg-sg-badge" : "bg-sg-night-muted"}`} />
        {tag.label}{seen ? ` · ${seen}` : ""}
      </div>
      <div title="Visits where the person didn't refuse cookies, last 30 days">Consent: {consent}</div>
    </a>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[232px_1fr]">
      <aside className="hidden lg:sticky lg:top-0 lg:block lg:h-dvh lg:overflow-y-auto">
        <Suspense>
          <SideNav
            siteId={site.id}
            badges={badges}
            brand={brand.enabled ? <BrandMark brand={brand} /> : <Logo variant="reverse" height={24} />}
            before={(agencies ?? 0) > 0 ? <a href="/agency" className="mb-2 flex min-h-11 items-center rounded-control px-2.5 text-sm font-medium text-sg-glow hover:bg-sg-night-2">← All clients</a> : undefined}
            switcher={<SiteSwitcher sites={sites.map((s) => ({ id: s.id, domain: s.domain }))} current={site.id} sub={sub} />}
            status={status}
          />
        </Suspense>
      </aside>
      <div className="min-w-0">
        <header className="flex flex-wrap items-center gap-3 border-b border-sg-line bg-sg-surface px-4 py-3 lg:px-8">
          <div className="min-w-0 lg:hidden">
            <div className="truncate font-semibold">{site.domain}</div>
            <div className="text-sm text-sg-muted">{sub}</div>
          </div>
          <Link href={`/${site.id}/site-health?tab=tracking#accuracy`} className={`rounded-full px-3 py-1 text-sm font-medium ${accTone}`} title="How sure Sigmere is that every lead is counted">{accuracy}</Link>
          {isDemoMode() && <ExamplePill />}
          <form action={`/${site.id}/ask`} method="get" role="search" aria-label="Ask about your data" className="order-last w-full sm:order-none sm:ml-auto sm:w-auto">
            <label htmlFor="ask" className="sr-only">Ask about your data</label>
            <input id="ask" name="q" type="search" placeholder="Ask: why did calls drop last week?" maxLength={300}
              className="min-h-11 w-full rounded-button border border-sg-line bg-sg-paper px-3 text-sm sm:w-80" />
          </form>
          <form action="/auth/signout" method="post" className="ml-auto sm:ml-0">
            <button className="min-h-11 px-3 text-sm text-sg-ink-2 underline-offset-4 hover:underline">Sign out</button>
          </form>
        </header>
        <div className="px-4 pb-24 pt-6 lg:px-8 lg:pb-8">{children}</div>
        <div className="fixed inset-x-0 bottom-0 z-20 lg:hidden">
          <Suspense><PhoneNav siteId={site.id} badges={badges} /></Suspense>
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
