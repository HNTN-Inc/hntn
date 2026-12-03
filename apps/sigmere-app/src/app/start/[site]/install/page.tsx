import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, StatusDot } from "@hntn/sigmere-ui";
import { InstallGuide } from "@/components/InstallGuide";
import { siteDetail, snippetFor } from "@/lib/site-detail";
import { StepHeader } from "../StepHeader";
import { AutoRefresh, ReadOnMount } from "../client";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = { title: "Add your tag" };

/** Step 1 of 3: the one line, platform guides, and a live "Waiting for your tag…". */
export default async function InstallStep({ params }: { params: Promise<{ site: string }> }) {
  const { site: siteId } = await params;
  const site = await siteDetail(siteId);
  if (!site) notFound();
  const live = site.status === "live";
  const platform = "platform" in site.business_profile ? site.business_profile.platform?.value : site.platform;

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-8 px-4 py-6 sm:py-8">
      <StepHeader siteId={site.id} step={1} />
      {!live && <AutoRefresh seconds={5} />}
      <ReadOnMount siteId={site.id} needed={!site.profile_read_at} />
      <div>
        <h1 className="font-display text-[34px] font-semibold leading-tight sm:text-[40px]">Add one line to {site.domain}</h1>
        <p className="mt-2 text-lg text-sg-ink-2">It’s the only setup. Sigmere reads the rest of your business from your site while you do this.</p>
      </div>
      <Card>
        <InstallGuide snippet={snippetFor(site.site_key)} domain={site.domain} platform={platform ?? null} />
      </Card>
      <div className="flex flex-wrap items-center gap-4 border-t border-sg-line pt-5">
        <div aria-live="polite">
          <StatusDot tone={live ? "ok" : "off"} label={live ? "Your tag is live" : "Waiting for your tag… open your website once it’s added"} />
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {live ? (
            <Link href={`/start/${site.id}/business`} className="inline-flex min-h-12 items-center rounded-button bg-sg-signal px-5 font-semibold text-white hover:bg-sg-signal-deep">Continue</Link>
          ) : (
            <Link href={`/start/${site.id}/business`} className="min-h-11 content-center text-sm text-sg-ink-2 underline underline-offset-4">I’ll add it later, keep going</Link>
          )}
        </div>
      </div>
    </main>
  );
}
