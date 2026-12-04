import { notFound } from "next/navigation";
import Link from "next/link";
import { siteDetail } from "@/lib/site-detail";
import { navStats } from "@/lib/report";
import { tabOf } from "@/lib/nav";
import { PageHeader } from "@/components/PageHeader";
import WebsiteTab from "./_website/page";
import TrackingTab from "./_tracking/page";

export const dynamic = "force-dynamic";

/** Site health = the existing Website and Tracking pages, unchanged, as two tabs. */
export default async function SiteHealthPage({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { site: siteId } = await params;
  const sp = await searchParams;
  if (!(await siteDetail(siteId))) notFound();
  const tab = tabOf("site-health", sp.tab);
  const stats = await navStats(siteId).catch(() => null);
  return (
    <>
      <PageHeader siteId={siteId} title="Site health" page="site-health" tab={tab} sp={sp} filters={tab === "website"} />
      {(stats?.unverified ?? 0) > 0 && (
        <p className="mb-4 rounded-control bg-sg-leak-tint px-3 py-2 text-sm text-sg-leak-text">
          Your tag ran on {stats!.unverified === 1 ? "a site" : `${stats!.unverified} sites`} that {stats!.unverified === 1 ? "isn't" : "aren't"} on your allowed list, so those visits aren&apos;t counted.{" "}
          <Link href={`/${siteId}/settings#unverified`} className="font-medium underline underline-offset-4">Review unverified domains</Link>
        </p>
      )}
      {tab === "website" ? <WebsiteTab params={params} searchParams={searchParams} /> : <TrackingTab params={params} />}
    </>
  );
}
