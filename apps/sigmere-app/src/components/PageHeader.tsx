import type { ReactNode } from "react";
import { Suspense } from "react";
import Link from "next/link";
import { Tabs } from "@hntn/sigmere-ui";
import { FilterBar } from "@hntn/sigmere-ui/filters";
import { parseFilters, unsupported, unsupportedNote, withFilters, type Filters, type WidgetKind } from "@hntn/sigmere";
import { supabaseServer } from "@hntn/core/supabase/server";
import { navStats } from "@/lib/report";
import { TABS, type TabbedPage } from "@/lib/nav";

type SP = Record<string, string | string[] | undefined>;

const AppLink = ({ href, className, children, ...rest }: { href: string; className?: string; children: ReactNode; "aria-current"?: "page" }) => (
  <Link href={href} className={className} aria-current={rest["aria-current"]}>{children}</Link>
);

/**
 * Title, tabs and the global filter bar, in that order (v2 boards). Tabs are links that keep the filters.
 * `filters={false}` for views the filters don't apply to (e.g. Tracking status).
 */
export async function PageHeader({
  siteId, title, sub, page, tab, sp, filters = true, right, tabBadges,
}: {
  siteId: string;
  title: string;
  sub?: string;
  page?: TabbedPage;
  tab?: string;
  sp: SP;
  filters?: boolean;
  right?: ReactNode;
  tabBadges?: Record<string, number | null>;
}) {
  const f = parseFilters(sp);
  const [stats, labels] = filters ? await Promise.all([navStats(siteId).catch(() => null), valueLabels(siteId, f)]) : [null, {}];
  return (
    <div className="mb-6 flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[32px] font-semibold leading-tight sm:text-[40px]">{title}</h1>
          {sub && <p className="mt-1 text-sg-ink-2">{sub}</p>}
        </div>
        {right}
      </div>
      {page && tab && (
        <Tabs
          label={`${title} views`}
          active={tab}
          link={AppLink}
          tabs={TABS[page].map((t) => ({ key: t.key, label: t.label, badge: tabBadges?.[t.key] ?? null, href: withFilters(`/${siteId}/${page}?tab=${t.key}`, sp) }))}
        />
      )}
      {filters && (
        <Suspense>
          <FilterBar endpoint={`/api/sites/${siteId}`} multiDomain={(stats?.hosts ?? 0) > 1 || !!f.dims.site} labels={labels} />
        </Suspense>
      )}
    </div>
  );
}

/** Display names for values already in the URL (campaign id → name from the ad platform). */
async function valueLabels(siteId: string, f: Filters): Promise<Record<string, string>> {
  if (!f.dims.camp) return {};
  const db = await supabaseServer();
  const { data } = await db.from("ad_spend_daily").select("campaign_name").eq("site_id", siteId).eq("campaign_id", f.dims.camp).not("campaign_name", "is", null).limit(1).maybeSingle();
  return data?.campaign_name ? { [`camp:${f.dims.camp}`]: data.campaign_name as string } : {};
}

/** A widget a filter can't apply to says so in one short line (and shows the unfiltered number). */
export function FilterNote({ sp, kind }: { sp: SP; kind: WidgetKind }) {
  const note = unsupportedNote(unsupported(parseFilters(sp), kind));
  return note ? <p className="mt-1 text-xs text-sg-muted">{note}</p> : null;
}
