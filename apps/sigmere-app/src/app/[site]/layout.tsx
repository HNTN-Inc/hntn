import { notFound } from "next/navigation";
import { isDemoMode } from "@hntn/core";
import { ExamplePill, Logo, StatusDot } from "@hntn/sigmere-ui";
import { mySites } from "@/lib/sites";
import { SideNav } from "@/components/SideNav";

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

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="hidden border-r border-sg-line bg-sg-surface lg:flex lg:flex-col">
        <div className="p-5"><Logo height={24} /></div>
        <div className="px-3">
          <label htmlFor="site-switch" className="sr-only">Site</label>
          <select id="site-switch" defaultValue={site.id} className="min-h-11 w-full rounded-control border border-sg-line bg-sg-surface px-3 text-sm" disabled={sites.length < 2}>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.domain}</option>)}
          </select>
        </div>
        <SideNav siteId={site.id} />
        <a href={`/${site.id}/install`} className="mt-auto block border-t border-sg-line-soft p-4 hover:bg-sg-line-soft"><StatusDot tone={tag.tone} label={tag.label} /></a>
      </aside>
      <div className="min-w-0">
        <header className="flex flex-wrap items-center gap-3 border-b border-sg-line bg-sg-surface px-4 py-3 lg:px-8">
          <div className="min-w-0">
            <div className="truncate font-semibold">{site.domain}</div>
            <div className="text-sm text-sg-muted">{[site.industry ?? "Industry not detected yet", site.city].filter(Boolean).join(" · ")}</div>
          </div>
          {isDemoMode() && <ExamplePill />}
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
