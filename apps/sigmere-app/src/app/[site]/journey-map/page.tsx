import { notFound } from "next/navigation";
import { Card } from "@hntn/sigmere-ui";
import { siteDetail } from "@/lib/site-detail";
import { tabOf } from "@/lib/nav";
import { PageHeader } from "@/components/PageHeader";

export const dynamic = "force-dynamic";

export default async function JourneyMapPage({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { site: siteId } = await params;
  const sp = await searchParams;
  if (!(await siteDetail(siteId))) notFound();
  const tab = tabOf("journey-map", sp.tab);
  return (
    <>
      <PageHeader siteId={siteId} title="Journey Map" sub="Ad traffic is coming in. Why isn't it converting, and where does it drop off most?" page="journey-map" tab={tab} sp={sp} />
      <Card className="max-w-xl">
        <p className="font-medium">Being built</p>
        <p className="mt-1 text-sg-ink-2">The drop-off flow, its reasons and Go deeper arrive in the next update. Until then this shows nothing rather than made-up numbers.</p>
      </Card>
    </>
  );
}
