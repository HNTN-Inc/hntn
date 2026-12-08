import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, fmtMoney, JourneyTimeline, PageBars, StoryLine, type TimelineStep } from "@hntn/sigmere-ui";
import {
  channelShort, collapse, durationLabel, gapLabel, isHealthSensitive, kindOfIndustry, leakOf, pageName, PAID_CHANNELS, pageTypeLabel,
  sharedCredit, storySentence, withFilters, type Chip, type Ending, type Visit,
} from "@hntn/sigmere";
import { supabaseServer } from "@hntn/core/supabase/server";
import { siteDetail, type SiteDetail } from "@/lib/site-detail";
import { pageFilters } from "@/lib/filters";
import { journeyData } from "@/lib/journey";
import { campaignNames, shortName, visitorLabel, visitsFor } from "@/lib/customers";
import { OutcomeButtons, SpamToggle } from "../client";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const KINDS: Record<string, string> = { call: "Phone call", form: "Form", booking: "Booking", chat: "Chat", other: "Customer" };
const DONE: Record<string, string> = { call: "Called", form: "Sent a form", booking: "Booked", chat: "Chatted", other: "Became a customer" };
const FIELD_LABELS: Record<string, string> = { name: "Name", email: "Email", phone: "Phone", postal_code: "Postal code", message: "Message", service: "Service" };
const OFFLINE: Record<string, string> = { walk_in: "Walk-in", referral: "Referral", repeat: "Returning customer", phone: "Phone call", other: "Offline" };
const STEP: Record<string, string> = { form: "started a form", booking: "started booking", checkout: "reached checkout" };
const DEVICE: Record<string, string> = { phone: "phone", desktop: "computer", tablet: "tablet" };
const pct = (x: number) => `${Math.round(x * 100)}%`;

interface Lead {
  id: string; ts: string; kind: string; status: string; visitor_id: string | null; is_spam: boolean; spam_reason: string | null; dedupe_of: string | null;
  value_cents: number | null; fields_safe: Record<string, string> | null; fsa: string | null; offline: string | null; is_soft?: boolean;
}

export default async function CustomerJourney({ params, searchParams }: { params: Promise<{ site: string; lead: string }>; searchParams: Promise<SP> }) {
  const { site: siteId, lead: raw } = await params;
  const sp = await searchParams;
  const site = await siteDetail(siteId);
  if (!site) notFound();
  const db = await supabaseServer();

  // A customer (lead id) or an anonymous visitor who dropped off ("v-<visitor id>").
  let lead: Lead | null = null;
  let visitorId: string | null = null;
  if (/^[0-9a-f-]{36}$/.test(raw)) {
    const { data } = await db.from("leads").select("id, ts, kind, status, visitor_id, is_spam, spam_reason, dedupe_of, value_cents, fields_safe, fsa, offline, is_soft").eq("id", raw).eq("site_id", siteId).maybeSingle();
    if (!data) notFound();
    lead = data as Lead;
    visitorId = lead.visitor_id;
  } else {
    const v = decodeURIComponent(raw);
    if (!v.startsWith("v-") || !/^[\w:.-]{1,120}$/.test(v.slice(2))) notFound();
    visitorId = v.slice(2);
    const { data: seen } = await db.from("sessions").select("id").eq("site_id", siteId).eq("visitor_id", visitorId).limit(1).maybeSingle();
    if (!seen) notFound();
    const { data: became } = await db.from("leads").select("id").eq("site_id", siteId).eq("visitor_id", visitorId).eq("is_test", false).order("ts", { ascending: false }).limit(1).maybeSingle();
    if (became) lead = (await db.from("leads").select("id, ts, kind, status, visitor_id, is_spam, spam_reason, dedupe_of, value_cents, fields_safe, fsa, offline, is_soft").eq("id", became.id).maybeSingle()).data as Lead;
  }

  const end = lead ? new Date(lead.ts) : new Date();
  const visits = visitorId ? (await visitsFor(siteId, new Map([[visitorId, end]]))).get(visitorId) ?? [] : [];
  const ending: Ending = lead ? { kind: "lead", lead: lead.kind as "call", status: lead.status, offline: lead.offline, soft: lead.is_soft } : { kind: "dropped" };
  const health = isHealthSensitive(site.industry);
  const name = lead ? shortName(lead.fields_safe) : null;
  const who = name ?? (lead?.offline ? "Offline customer" : visitorLabel(visitorId));
  const money = (c: number) => fmtMoney(c, site.currency);
  const tz = site.timezone;
  const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: tz });
  const kind = kindOfIndustry(site.industry);

  // ---- the timeline: one step per visit, then the outcome
  const leaks = visits.map((v, i) => (lead && i === visits.length - 1 && v.acted ? null : leakOf(v, kind)));
  const lastLeak = leaks.reduce<number>((a, l, i) => (l ? i : a), -1);
  const rawStep = Number(one(sp.step));
  const sel = Number.isInteger(rawStep) && rawStep >= 0 && rawStep < visits.length ? rawStep : lastLeak >= 0 ? lastLeak : visits.length - 1;
  const camps = await campaignNames(siteId, [...new Set(visits.map((v) => v.campaign_id).filter(Boolean))] as string[]);
  const here = (extra: Record<string, string>) => withFilters(`/${siteId}/customers/${raw}?${new URLSearchParams(extra)}`, sp);
  const steps: TimelineStep[] = visits.map((v, i) => {
    const chips: Chip[] = v.pages.slice(0, 4).map((p, j) => ({ t: chipName(p, health) + (v.pages.length === 1 && j === 0 && p.ms ? ` ${durationLabel(p.ms)}` : ""), tone: "page" as const }));
    if (v.pages.length > 4) chips.push({ t: `+${v.pages.length - 4} pages`, tone: "page" });
    if (v.formQuit !== null && !(lead && i === visits.length - 1 && v.acted === "form")) chips.push({ t: v.formQuit ? `Form ✕ ${v.formQuit}` : "Form ✕", tone: "left" });
    else if (leaks[i]) chips.push({ t: v.bookingClicked ? "Left at booking" : "Left", tone: "left" });
    else if (v.acted) chips.push({ t: DONE[v.acted === "text" || v.acted === "email" ? "other" : v.acted === "booking" ? "booking" : v.acted] ?? "Reached out", tone: "ok" });
    return {
      key: v.id, when: when(v.at), gap: i > 0 ? gapLabel(visits[i - 1]!.endAt, v.at, tz) : undefined,
      title: titleOf(v, camps), flag: leaks[i] ? "Left" : lead && i === visits.length - 1 ? (visits.length > 1 ? "Closed it" : "Started and closed it") : undefined,
      chips, leak: !!leaks[i], href: here({ step: String(i) }),
    };
  });
  if (lead) {
    steps.push({ key: "lead", when: when(lead.ts), gap: undefined, title: lead.offline ? OFFLINE[lead.offline] ?? "Offline" : lead.is_soft ? "Clicked to book (booking not confirmed)" : DONE[lead.kind] ?? "Reached out", flag: "Customer", chips: [{ t: lead.is_soft ? "Booking click" : KINDS[lead.kind] ?? "Customer", tone: lead.is_soft ? "page" : "ok" }], outcome: true });
    if (lead.status === "won") steps.push({ key: "paid", when: "", title: lead.value_cents != null ? `Paid ${money(lead.value_cents)}` : "Paid", chips: [{ t: "Paid", tone: "ok" }], outcome: true });
    else if (lead.status === "showed") steps.push({ key: "showed", when: "", title: "Showed up", chips: [{ t: "Showed", tone: "ok" }], outcome: true });
  }

  const v = visits[sel] ?? null;
  const [insight, common, sent] = await Promise.all([
    v && leaks[sel] ? leakInsight(site, leaks[sel]!).catch(() => null) : Promise.resolve(null),
    lead ? howCommon(siteId, visits).catch(() => null) : Promise.resolve(null),
    lead ? db.from("conversion_uploads").select("id", { count: "exact", head: true }).eq("lead_id", lead.id).eq("status", "sent") : Promise.resolve({ count: 0 }),
  ]);
  const credit = sharedCredit(visits.map((x) => x.channel));
  const seq = collapse(visits.map((x) => x.channel));
  const days = visits.length ? Math.max(1, Math.ceil((end.getTime() - new Date(visits[0]!.at).getTime()) / 86_400_000)) : 0;
  const story = storySentence(visits, ending, { tz, money, valueCents: lead?.value_cents ?? null, who: name ? name.split(" ")[0] : "They" });
  const fields = (lead?.fields_safe ?? {}) as Record<string, string>;
  const statusChip = lead ? ({ new: "Waiting", booked: "Booked", showed: "Showed up", won: lead.value_cents != null ? `Paid ${money(lead.value_cents)}` : "Paid", lost: "Not a fit", unknown: "Unknown" } as Record<string, string>)[lead.status] : "Dropped off";

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Breadcrumb" className="text-sm text-sg-ink-2">
        <Link href={withFilters(`/${siteId}/customers${lead ? "" : "?tab=dropped"}`, sp)} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Customers</Link> › Journey
      </nav>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[32px] font-semibold leading-tight sm:text-[40px]">{who}</h1>
          <p className="mt-1 text-sg-ink-2">
            {[
              lead ? (lead.is_soft ? "Booking click (not confirmed)" : KINDS[lead.kind] ?? "Customer") : `Anonymous visitor who ${STEP[visits.some((x) => x.bookingClicked) ? "booking" : "form"]} and left`,
              visits.length ? `${visits.length} visit${visits.length === 1 ? "" : "s"} over ${days} day${days === 1 ? "" : "s"}` : null,
              visits[0]?.device ? DEVICE[visits[0].device] ?? visits[0].device : null,
              name && visitorId && !visitorId.startsWith("offline:") ? `${visitorLabel(visitorId)} until they reached out` : null,
              lead?.fsa ? `area ${lead.fsa}` : null,
            ].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <span className={`rounded-full px-3 py-1 text-sm font-medium ${lead ? "bg-sg-signal-tint text-sg-signal-deep" : "bg-sg-leak-tint text-sg-leak-text"}`}>{statusChip}</span>
          {(sent.count ?? 0) > 0 && <span className="rounded-full bg-sg-line-soft px-3 py-1 text-sm text-sg-ink-2">Sent to Google Ads ✓</span>}
          {lead?.is_spam && <span className="rounded-full bg-sg-line-soft px-3 py-1 text-sm text-sg-muted">Spam ({lead.spam_reason ?? "marked"})</span>}
          {lead?.dedupe_of && <span className="rounded-full bg-sg-line-soft px-3 py-1 text-sm text-sg-muted">Duplicate (not counted twice)</span>}
        </div>
      </header>

      <StoryLine source="Written from the visits Sigmere's tag saw; every number is from your data.">{story}</StoryLine>

      <section aria-labelledby="jm-h" className="rounded-card border border-sg-line bg-sg-surface p-5">
        <header className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="jm-h" className="text-base font-semibold">{name ? `${name.split(" ")[0]}'s` : "Their"} Journey Map</h2>
          {visits.length > 0 && <span className="text-xs text-sg-muted">Tap a visit to see exactly what happened</span>}
        </header>
        {steps.length ? <JourneyTimeline steps={steps} selected={v ? sel : null} link={L} /> : <p className="text-sm text-sg-ink-2">No website visits recorded (added offline, a call we couldn&apos;t match to a visit, or the visitor declined cookies).</p>}
      </section>

      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <div className="flex flex-col gap-4">
          {v && (
            <Card title={`Visit ${sel + 1} · ${channelShort(v.channel)}`} source={sourceLine(v, camps)}>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {facts(v).map(([k, val]) => (
                  <div key={k}><dt className="text-xs text-sg-muted">{k}</dt><dd className="font-display text-lg font-semibold">{val}</dd></div>
                ))}
              </dl>
              <h3 className="mb-2 mt-5 text-sm font-semibold">Page by page</h3>
              {v.pages.length ? (
                <PageBars rows={v.pages.map((p, j) => {
                  const lastPage = j === v.pages.length - 1;
                  const leftHere = lastPage && !!leaks[sel];
                  return {
                    page: pageName(p, health), time: durationLabel(p.ms), ms: p.ms,
                    did: [p.scroll != null ? `Scrolled ${Math.round(p.scroll)}% of the page.` : null, p.did.length ? `${p.did.join(". ")}.` : lastPage && leftHere ? "Tapped nothing." : null].filter(Boolean).join(" ") || "Viewed the page.",
                    end: leftHere ? (v.formQuit ? `Left at ${v.formQuit}` : "Left here") : lastPage && v.acted ? DONE[v.acted === "booking" ? "booking" : v.acted === "form" ? "form" : "call"] : undefined,
                    leak: leftHere,
                  };
                })} />
              ) : <p className="text-sm text-sg-ink-2">No page views recorded for this visit.</p>}
              {leaks[sel] ? (
                <div className="mt-5 rounded-control border border-sg-leak bg-sg-leak-tint p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-sg-leak-text">
                    Drop-off{insight?.monthlyCents ? ` · ~${money(insight.monthlyCents)}/mo est. at this step` : ""}
                  </p>
                  {insight ? (
                    <>
                      <p className="mt-1 font-medium">{insight.headline}</p>
                      <p className="mt-1 text-sm text-sg-ink-2">{insight.pattern}</p>
                      {insight.fix && <p className="mt-2 text-sm"><span className="font-medium">Fastest fix:</span> {insight.fix}</p>}
                      <Link href={withFilters(`/${siteId}/journey-map?stage=${insight.toKey}`, sp)} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">See this drop for everyone</Link>
                    </>
                  ) : (
                    <p className="mt-1 text-sm text-sg-ink-2">They left {leaks[sel] === "done" ? "before finishing" : "here"}. The pattern for everyone is on the Journey Map.</p>
                  )}
                </div>
              ) : v.acted ? (
                <div className="mt-5 rounded-control border border-sg-signal bg-sg-signal-tint p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-sg-signal-deep">Worked</p>
                  <p className="mt-1 text-sm">This visit ended with them reaching out{v.campaign_id ? ` (${camps.get(v.campaign_id) ?? "campaign " + v.campaign_id})` : ""}.</p>
                </div>
              ) : null}
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-4">
          {lead && (
            <Card title="What happened?">
              <OutcomeButtons siteId={siteId} leadId={lead.id} status={lead.status} valueCents={lead.value_cents} />
              <div className="mt-2 border-t border-sg-line-soft pt-2"><SpamToggle siteId={siteId} leadId={lead.id} spam={lead.is_spam} /></div>
              <p className="mt-2 text-xs text-sg-muted">Replying happens in your phone, inbox or CRM. Sigmere only records the journey.</p>
            </Card>
          )}
          <Card title="Who gets credit" source="Shared evenly across the path">
            {credit.length ? (
              <>
                <p className="text-sm">
                  {credit.map((c, i) => (
                    <span key={c.channel}>{i > 0 && " · "}<span className="font-medium">{channelShort(c.channel)}</span> {pct(c.share)}{c.started && c.closed ? " (started and closed it)" : c.started ? " (started it)" : c.closed ? " (closed it)" : ""}</span>
                  ))}
                </p>
                {seq.length > 1 && PAID_CHANNELS.includes(seq[seq.length - 1]!) && (
                  <p className="mt-1 text-sm text-sg-ink-2">{channelShort(seq[seq.length - 1])} alone would claim 100%.</p>
                )}
              </>
            ) : <p className="text-sm text-sg-ink-2">{lead?.offline ? `Came in offline (${OFFLINE[lead.offline] ?? "offline"}).` : "No visits to give credit to."}</p>}
          </Card>
          {lead && (
            <Card title="How common is this path?" source="Last 30 days">
              {common ? (
                <p className="text-sm">
                  {common.same} of {common.total} customers ({pct(common.same / Math.max(1, common.total))}) took this same path{seq.length > 1 ? ` (${seq.map(channelShort).join(" → ")})` : seq.length ? ` (straight from ${channelShort(seq[0])})` : ""}.
                  {common.booked > 0 ? ` ${common.sameBooked} of ${common.booked} booked customers did.` : ""}
                </p>
              ) : <p className="text-sm text-sg-muted">—</p>}
              <Link href={withFilters(`/${siteId}/journey-map?tab=paths`, sp)} className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">See common paths</Link>
            </Card>
          )}
          {lead && (
            <Card title="What they sent" source="Safe fields only">
              {Object.keys(fields).length ? (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                  {Object.entries(fields).map(([k, val]) => (
                    <div key={k} className="contents"><dt className="text-sg-muted">{FIELD_LABELS[k] ?? k}</dt><dd className="break-words">{val}</dd></div>
                  ))}
                </dl>
              ) : (
                <p className="text-sm text-sg-ink-2">{lead.offline ? "Added offline." : lead.kind === "call" ? "A phone tap has no form answers. The call itself happens on your phone." : "No answers kept: the visitor declined cookies, or the form had no safe fields."}</p>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

const L = ({ href, className, children, ...rest }: { href: string; className?: string; children: React.ReactNode; "aria-current"?: "step" | "true"; "aria-label"?: string }) => (
  <Link href={href} className={className} aria-current={rest["aria-current"]} aria-label={rest["aria-label"]}>{children}</Link>
);

function chipName(p: { path: string; type: string | null }, health: boolean): string {
  if (p.path === "/" || p.type === "home") return "Home";
  const t = p.type ? pageTypeLabel(p.type) : null;
  if (t && t !== "—") return t.split(" /")[0]!;
  if (health) return "Page";
  return p.path.length > 18 ? `${p.path.slice(0, 17)}…` : p.path;
}

function titleOf(v: Visit, camps: Map<string, string>): string {
  if (v.channel === "google_organic" || v.channel === "bing_organic") return "Searched and found you";
  if (v.campaign_id && camps.get(v.campaign_id)) return `${channelShort(v.channel)} · ${camps.get(v.campaign_id)}`;
  return channelShort(v.channel);
}

function sourceLine(v: Visit, camps: Map<string, string>): string | undefined {
  const parts = [v.platform, v.campaign_id ? camps.get(v.campaign_id) ?? `campaign ${v.campaign_id}` : null, v.keyword ? `“${v.keyword}”` : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : undefined;
}

function facts(v: Visit): [string, string][] {
  const third: [string, string] = v.formQuit !== null ? ["Form", v.formQuit ? `Quit at ${v.formQuit}` : "Not sent"] : v.maxScroll != null ? ["Scrolled", `${Math.round(v.maxScroll)}%`] : ["Did", v.acted ? DONE[v.acted === "booking" ? "booking" : v.acted === "form" ? "form" : "call"]! : "Nothing tapped"];
  return [["Time", durationLabel(v.engagedMs)], ["Pages", String(v.pageCount)], third, ["Device", v.device ? DEVICE[v.device] ?? v.device : "—"]];
}

/** The pattern behind a leak: the same step for everyone in the last 30 days, from the Journey Map. */
async function leakInsight(site: SiteDetail, toKey: string) {
  const { range } = pageFilters({});
  const data = await journeyData(site, range, {}, "visited");
  const order = data.dropoff.stages.map((s) => s.key);
  const allKeys = ["landed", "stayed", "saw_service", "saw_product", "saw_pricing", "added", "checkout", "started", "done"];
  const d = data.dropoff.drops.find((x) => x.toKey === toKey) ?? data.dropoff.drops.find((x) => allKeys.indexOf(x.toKey) >= allKeys.indexOf(toKey) && order.includes(x.toKey));
  if (!d) return null;
  const top = d.reasons[0];
  const headline = top && d.enough ? `${top.what}: ${top.evidence}` : `${d.lost.toLocaleString("en-CA")} people left ${d.where} in the last 30 days.`;
  const pattern = d.enough
    ? `${pct(1 - (d.rate ?? 0))} of the ${d.entering.toLocaleString("en-CA")} people who got this far left here${d.phone.rate !== null && d.desktop.rate !== null && d.phone.rate < d.desktop.rate - 0.05 ? `; on phones it's ${pct(1 - d.phone.rate)}` : ""}.`
    : `Fewer than 30 people reached this step in the last 30 days, so there's no pattern yet.`;
  return { toKey: d.toKey, headline, pattern, fix: d.fix, monthlyCents: d.monthlyCents };
}

/** Share of recent customers who took the same channel path. */
async function howCommon(siteId: string, visits: Visit[]) {
  const { range } = pageFilters({});
  const db = await supabaseServer();
  const { data, error } = await db.rpc("report_paths", { p_site: siteId, p_from: range.from.toISOString(), p_to: range.to.toISOString(), p_f: {} });
  if (error) return null;
  const rows = (data ?? []) as { booked: boolean; chans: string[] }[];
  if (!rows.length) return null;
  const mine = collapse(visits.map((v) => v.channel)).join(">");
  const same = rows.filter((r) => collapse(r.chans).join(">") === mine);
  return { total: rows.length, same: same.length, booked: rows.filter((r) => r.booked).length, sameBooked: same.filter((r) => r.booked).length };
}
