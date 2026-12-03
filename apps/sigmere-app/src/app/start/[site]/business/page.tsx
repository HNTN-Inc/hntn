import Link from "next/link";
import { notFound } from "next/navigation";
import { supabaseServer } from "@hntn/core/supabase/server";
import {
  INDUSTRY_DEFS, METRICS, benchmarkSource, geoCode, clientValue, formatBenchmark, pickBenchmark, readProblems,
  type BenchmarkRow, type BusinessProfile, type ValueEstimateRow,
} from "@hntn/sigmere";
import { fmtMoney } from "@hntn/sigmere-ui";
import { siteDetail } from "@/lib/site-detail";
import { StepHeader } from "../StepHeader";
import { FactRow, ReadAgain, ReadOnMount } from "../client";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = { title: "We read your business" };

const TAG_NAMES: Record<string, string> = {
  ga4: "Google Analytics", google_ads: "Google Ads", gtm: "Tag Manager", meta_pixel: "Meta pixel", linkedin: "LinkedIn",
  tiktok: "TikTok", clarity: "Clarity", ghl: "GoHighLevel forms", hinton_tag: "Hinton tag", sigmere: "Sigmere",
};
const BENCH_ORDER = ["cpc", "monthly_searches", "competitors", "households", "busiest_months", "lead_to_booked"];

/** Step 2 of 3: what we found (with sources and "Not right?"), what we noticed, local benchmarks. */
export default async function BusinessStep({ params }: { params: Promise<{ site: string }> }) {
  const { site: siteId } = await params;
  const site = await siteDetail(siteId);
  if (!site) notFound();
  const p = site.business_profile as Partial<BusinessProfile>;
  const read = !!site.profile_read_at;
  const pagesRead = p.pages_read ?? 0;

  const addr = p.address?.value;
  const place = { industry: site.industry, city: site.city, region: site.region, country: site.country, fsa: addr?.postal?.slice(0, 3) ?? null };
  const db = await supabaseServer();
  const [{ data: bench }, { data: est }] = await Promise.all([
    // only this place's rows: the "all" census rows alone cover 400+ areas
    db.from("benchmarks").select("*").in("industry", [site.industry ?? "", "all"]).in("geo_code", (["fsa", "city", "region", "country"] as const).map((l) => geoCode(l, place)).filter((c): c is string => !!c)),
    db.from("value_estimates").select("*").eq("industry", site.industry ?? ""),
  ]);
  const rows = (bench ?? []) as BenchmarkRow[];
  const value = clientValue({
    ownerCents: site.avg_client_value_cents, ownerSource: site.value_source, estimates: (est ?? []) as ValueEstimateRow[],
    place, industryLabel: p.industry?.value.label, estimateApproved: site.estimate_approved,
  });
  const tags = p.tags?.value ?? [];
  const problems = read ? readProblems(p as BusinessProfile) : [];
  const where = [site.city, site.region].filter(Boolean).join(", ");

  const facts: { field: Parameters<typeof FactRow>[0]["field"]; label: string; value: string | null; source: string; options?: { value: string; label: string }[]; placeholder?: string }[] = [
    { field: "name", label: "Business", value: p.name?.value ?? null, source: p.name?.source ?? "Not found on your site" },
    { field: "industry", label: "Business type", value: p.industry?.value.label ?? null, source: p.industry ? p.industry.source + (p.industry.confidence === "probable" ? " · please check" : "") : "We couldn’t tell for sure. Pick one.", options: INDUSTRY_DEFS.map((d) => ({ value: d.key, label: d.label })) },
    { field: "services", label: "Services", value: p.services?.value.join(", ") || null, source: p.services?.source ?? "None we could name", placeholder: "Comma-separated" },
    { field: "phone", label: "Phone", value: p.phone?.value ?? null, source: p.phone?.source ?? "No phone number found" },
    { field: null, label: "Address", value: addr ? [addr.line, addr.city, addr.region, addr.postal].filter(Boolean).join(", ") : null, source: p.address?.source ?? "No address found on your site" },
    { field: "service_area", label: "Where you work", value: p.service_area ? [p.service_area.value.city, ...p.service_area.value.towns.filter((t) => t !== p.service_area!.value.city)].filter(Boolean).join(", ") : null, source: p.service_area?.source ?? "Add the towns you serve", placeholder: "Towns, comma-separated" },
    { field: "hours", label: "Hours", value: p.hours?.value ?? null, source: p.hours?.source ?? "Not found", placeholder: "Mon–Fri 9am–5pm" },
    { field: "booking_tools", label: "How people book", value: [...(p.booking_tools?.value ?? []), ...(p.phone ? ["calls"] : [])].join(" · ") || null, source: p.booking_tools?.source ?? (p.phone ? "Found on your site" : "No booking tool found") },
    { field: "platform", label: "Website", value: p.platform?.value ?? null, source: p.platform?.source ?? "Not recognised" },
    { field: null, label: "Tags found", value: tags.length ? tags.map((t) => `${TAG_NAMES[t.kind] ?? t.kind}${t.max_per_page > 1 ? ` (×${t.max_per_page})` : ""}`).join(", ") : read ? "None" : null, source: p.tags?.source ?? "—" },
    { field: "client_value", label: "Value of a new client", value: value ? `${value.state === "local_estimate" ? `~${fmtMoney(value.low!, site.currency)}–${fmtMoney(value.high!, site.currency)}` : value.state === "owner" ? `~${fmtMoney(value.cents, site.currency)}` : fmtMoney(value.cents, site.currency)}` : null, source: value ? `${value.label} · ${value.source}` : "Add what a typical new client is worth to you. It turns leads into dollars.", placeholder: "Dollars, like 450" },
  ];

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-7 px-4 py-6 sm:py-8">
      <StepHeader siteId={site.id} step={2} />
      <ReadOnMount siteId={site.id} needed={!read} />
      <div>
        <h1 className="font-display text-[34px] font-semibold leading-tight sm:text-[40px]">{read ? "Here’s what we found." : "Reading your site…"}</h1>
        <p className="mt-2 text-lg text-sg-ink-2">
          {read ? `We read ${pagesRead} page${pagesRead === 1 ? "" : "s"} of ${site.domain}${process.env.GOOGLE_PLACES_API_KEY ? " and looked for your Google profile" : ""}. Fix anything that’s wrong; we never ask twice.` : `We’re reading up to 16 pages of ${site.domain}. This takes a few seconds.`}
        </p>
      </div>

      <div className="flex flex-wrap items-start gap-5">
        <section aria-label="What we found" className="min-w-0 flex-[1_1_520px] rounded-card border border-sg-line bg-sg-surface px-5 py-1 sm:px-6">
          {facts.map((f) => <FactRow key={f.label} siteId={site.id} {...f} editable={read} />)}
          <div className="flex flex-wrap items-center gap-3 py-4">
            <ReadAgain siteId={site.id} reading={!read} />
          </div>
        </section>

        <div className="flex min-w-0 flex-[1_1_400px] flex-col gap-5">
          <section aria-labelledby="noticed" className="rounded-card border border-sg-line bg-sg-surface p-5">
            <div className="flex items-baseline gap-3">
              <h2 id="noticed" className="text-base font-semibold">Tracking score</h2>
              <span className="ml-auto font-display text-[28px] font-semibold">—</span>
            </div>
            <p className="mt-1 text-sm text-sg-muted">The full tracking check (test lead, every page, every form) runs once your tag is live. It arrives with the Tracking page.</p>
            {problems.length > 0 && (
              <>
                <h3 className="mt-4 text-sm font-semibold">Already noticed</h3>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-sg-ink-2">
                  {problems.map((x) => <li key={x.code}>{x.title}</li>)}
                </ul>
              </>
            )}
          </section>

          <section aria-labelledby="bench" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="bench" className="text-lg font-semibold">Your local benchmarks</h2>
              <span className="text-[13px] text-sg-muted">{[p.industry?.value.label, where].filter(Boolean).join(" · ") || "Needs your business type"}</span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {BENCH_ORDER.map((m) => {
                const b = site.industry ? pickBenchmark(rows, m, place) : null;
                const extra = m === "competitors" && b ? pickBenchmark(rows, "competitor_rating", place) : null;
                return (
                  <div key={m} className="flex flex-col gap-1 rounded-[12px] border border-sg-line bg-sg-surface p-4">
                    <span className="text-[13px] text-sg-muted">{METRICS[m]!.label}</span>
                    <span className="font-display text-2xl font-semibold">{b ? `${formatBenchmark(b, site.currency)}${extra ? ` · avg ${formatBenchmark(extra)}` : ""}` : "—"}</span>
                    <span className="text-xs text-sg-muted">{b ? benchmarkSource(b) : `Unlocks with ${METRICS[m]!.unlock}`}</span>
                  </div>
                );
              })}
            </div>
            <p className="text-[13px] leading-relaxed text-sg-muted">Ranges are the middle half of businesses like yours (25th–75th percentile), with their source and date. Your own data is never shown to anyone else; network numbers use groups of 5 or more businesses.</p>
          </section>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-sg-line pt-5">
        <Link href={`/start/${site.id}/connect`} className="inline-flex min-h-12 items-center rounded-button bg-sg-signal px-5 font-semibold text-white hover:bg-sg-signal-deep">Looks right, continue</Link>
        <span className="text-sm text-sg-muted">Next: connect Google Ads and your CRM (optional)</span>
      </div>
    </main>
  );
}
