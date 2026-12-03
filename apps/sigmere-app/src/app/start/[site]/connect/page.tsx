import { notFound } from "next/navigation";
import { siteDetail } from "@/lib/site-detail";
import { StepHeader } from "../StepHeader";
import { finishOnboarding } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Connect" };

const CONNECTIONS = [
  { name: "Google Ads", unlocks: "Cost per lead and per booked job, keywords, and sending booked jobs back so Google finds more like them.", when: "ready" },
  { name: "GoHighLevel (CRM)", unlocks: "Which leads booked, showed and paid, so “Won $” is real instead of an estimate.", when: "ready" },
  { name: "Meta", unlocks: "Facebook and Instagram ad costs, and sending results back to Meta.", when: "Later" },
  { name: "Google Business Profile", unlocks: "Calls and direction requests from Google Maps.", when: "Later" },
  { name: "Search Console", unlocks: "The searches that bring people to your site for free.", when: "Later" },
  { name: "Microsoft Clarity", unlocks: "Recordings of visits where people got stuck.", when: "Later" },
];

/** Step 3 of 3: optional connections, each saying what it unlocks. Always skippable. */
export default async function ConnectStep({ params }: { params: Promise<{ site: string }> }) {
  const { site: siteId } = await params;
  const site = await siteDetail(siteId);
  if (!site) notFound();
  const finish = finishOnboarding.bind(null, site.id);
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-7 px-4 py-6 sm:py-8">
      <StepHeader siteId={site.id} step={3} />
      <div>
        <h1 className="font-display text-[34px] font-semibold leading-tight sm:text-[40px]">Connect what you use (optional)</h1>
        <p className="mt-2 text-lg text-sg-ink-2">Sigmere already counts your calls, forms and bookings. Each connection adds money and outcomes. You can do this any time from Settings.</p>
      </div>
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {CONNECTIONS.map((c) => (
          <li key={c.name} className="flex flex-col gap-2 rounded-card border border-sg-line bg-sg-surface p-5">
            <div className="flex items-baseline gap-2">
              <h2 className="font-semibold">{c.name}</h2>
              {c.when !== "ready" && <span className="ml-auto rounded-full bg-sg-line-soft px-2 py-0.5 text-xs text-sg-ink-2">{c.when}</span>}
            </div>
            <p className="text-sm text-sg-ink-2">Unlocks: {c.unlocks}</p>
            {c.when === "ready" ? (
              <a href={c.name === "Google Ads" ? `/api/google-ads/connect?site=${site.id}` : `/${site.id}/connections`} className="mt-auto inline-flex min-h-11 items-center self-start rounded-button border border-sg-line px-4 text-sm font-medium hover:bg-sg-line-soft">Connect</a>
            ) : (
              <button type="button" disabled className="mt-auto min-h-11 self-start rounded-button border border-sg-line px-4 text-sm text-sg-muted">Connect · coming soon</button>
            )}
          </li>
        ))}
      </ul>
      <form action={finish} className="flex flex-wrap items-center gap-3 border-t border-sg-line pt-5">
        <button className="inline-flex min-h-12 items-center rounded-button bg-sg-signal px-5 font-semibold text-white hover:bg-sg-signal-deep">Go to my dashboard</button>
        <span className="text-sm text-sg-muted">Do this later: nothing here is required.</span>
      </form>
    </main>
  );
}
