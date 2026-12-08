import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, fmtMoney, PathChips } from "@hntn/sigmere-ui";
import { clientValue, creditLine, hasSegment, industryByKey, journeyChips, rangeLabel, withFilters, type ValueEstimateRow } from "@hntn/sigmere";
import { supabaseServer } from "@hntn/core/supabase/server";
import { siteDetail } from "@/lib/site-detail";
import { Empty, Table, Td } from "@/components/report";
import { PageHeader } from "@/components/PageHeader";
import { pageFilters } from "@/lib/filters";
import { tabOf } from "@/lib/nav";
import { shortName, visitorLabel, visitsFor } from "@/lib/customers";
import { AddOfflineCustomer } from "./client";

export const dynamic = "force-dynamic";

const KINDS: Record<string, string> = { call: "Phone call", form: "Form", booking: "Booking", chat: "Chat", other: "Customer" };
const STATUS: Record<string, { label: string; tone: "ok" | "wait" | "left" | "off" }> = {
  new: { label: "Waiting", tone: "wait" }, booked: { label: "Booked", tone: "ok" }, showed: { label: "Showed", tone: "ok" },
  won: { label: "Paid", tone: "ok" }, lost: { label: "Not a fit", tone: "off" }, unknown: { label: "Unknown", tone: "off" },
};
const TONE = { ok: "bg-sg-signal-tint text-sg-signal-deep", wait: "bg-sg-line-soft text-sg-ink-2", left: "bg-sg-leak-tint text-sg-leak-text", off: "bg-sg-line-soft text-sg-muted" };
const STEP: Record<string, string> = { form: "Form", booking: "Booking form", checkout: "Checkout" };
const PAGE = 100;

type Lead = {
  id: string; ts: string; kind: string; status: string; is_spam: boolean; dedupe_of: string | null; visitor_id: string | null; offline: string | null;
  fsa: string | null; value_cents: number | null; outcome_source: string; fields_safe: Record<string, unknown> | null; is_soft?: boolean;
};
type Counts = { all: number; paid: number; booked: number; waiting: number; dropped: number };

export default async function CustomersPage({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { site: siteId } = await params;
  const sp = await searchParams;
  const site = await siteDetail(siteId);
  if (!site) notFound();
  const { f, range, pf } = pageFilters(sp);
  const tab = tabOf("customers", sp.tab);
  const page = Math.max(0, Number(sp.page ?? 0) || 0);
  const showSpam = sp.spam === "1";
  const db = await supabaseServer();
  const span = { p_site: siteId, p_from: range.from.toISOString(), p_to: range.to.toISOString(), p_f: pf };
  const { data: countsData } = await db.rpc("customer_counts", span);
  const counts = (countsData ?? { all: 0, paid: 0, booked: 0, waiting: 0, dropped: 0 }) as Counts;

  const tz = site.timezone;
  const when = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: tz });
  const header = (
    <PageHeader
      siteId={siteId} title="Customers" page="customers" tab={tab} sp={sp}
      sub={`${rangeLabel(f)} · every call, form, booking and order, with its Journey Map`}
      tabBadges={{ all: counts.all, paid: counts.paid, booked: counts.booked, waiting: counts.waiting, dropped: counts.dropped }}
      right={
        <div className="flex flex-wrap items-center gap-2">
          <a href={withFilters(`/api/sites/${siteId}/customers/export?tab=${tab}`, sp)} className="inline-flex min-h-11 items-center rounded-button border border-sg-line px-4 text-sm font-medium hover:border-sg-ink-2" download>
            Export CSV
          </a>
          <AddOfflineCustomer siteId={siteId} currency={site.currency} />
        </div>
      }
    />
  );

  // ------------------------------------------------------------ Dropped off (anonymous visitors)
  if (tab === "dropped") {
    const { data, error } = await db.rpc("report_dropped", { ...span, p_limit: PAGE, p_offset: page * PAGE });
    if (error) return <>{header}<ErrorCard /></>;
    const d = data as { total: number; rows: { visitor_id: string; at: string; step: string }[] };
    const visits = await visitsFor(siteId, new Map(d.rows.map((r) => [r.visitor_id, new Date(r.at)])), { maxVisits: 12 });
    return (
      <>
        {header}
        <Card>
          {d.rows.length === 0 ? (
            <Empty title="Nobody dropped off in this period">Visitors who start a form, booking or checkout and leave show up here, anonymously.</Empty>
          ) : (
            <Table head={["Who", "Journey Map", "Started by → closed by", "Status", "Value"]} caption="Visitors who dropped off">
              {d.rows.map((r) => {
                const v = visits.get(r.visitor_id) ?? [];
                return (
                  <tr key={r.visitor_id}>
                    <Td first>
                      <Link href={withFilters(`/${siteId}/customers/v-${encodeURIComponent(r.visitor_id)}`, sp)} className="font-medium underline-offset-4 hover:underline">{visitorLabel(r.visitor_id)}</Link>
                      <div className="text-xs text-sg-muted">{STEP[r.step] ?? "Form"} · {when(r.at)}</div>
                    </Td>
                    <Td first><PathChips chips={journeyChips(v, { kind: "dropped" })} /></Td>
                    <Td first>{creditLine(v.map((x) => x.channel))}</Td>
                    <Td first><Pill tone="left">Dropped off</Pill></Td>
                    <Td><span className="text-sg-muted">—</span></Td>
                  </tr>
                );
              })}
            </Table>
          )}
          <Pager page={page} total={d.total} sp={sp} />
          <p className="mt-4 text-xs text-sg-muted">&ldquo;Dropped off&rdquo; shows visitors who started a form, booking or checkout and left. They&apos;re anonymous until they give their details.</p>
        </Card>
      </>
    );
  }

  // ------------------------------------------------------------ Customers (leads)
  let q = db
    .from("leads")
    .select("id, ts, kind, status, is_spam, dedupe_of, visitor_id, offline, fsa, value_cents, outcome_source, fields_safe, is_soft", { count: "exact" })
    .eq("site_id", siteId).eq("is_test", false)
    .gte("ts", range.from.toISOString()).lt("ts", range.to.toISOString())
    .order("ts", { ascending: false });
  if (hasSegment(f)) {
    const { data: ids, error: fe } = await db.rpc("f_leads", span).select("id").limit(5000);
    if (fe) return <>{header}<ErrorCard /></>;
    q = q.in("id", ((ids ?? []) as { id: string }[]).map((r) => r.id).concat("00000000-0000-0000-0000-000000000000"));
  }
  if (!showSpam) q = q.eq("is_spam", false).is("dedupe_of", null);
  if (tab === "paid") q = q.eq("status", "won");
  else if (tab === "booked") q = q.in("status", ["booked", "showed", "won"]);
  else if (tab === "waiting") q = q.eq("status", "new");
  if (sp.kind && KINDS[sp.kind]) q = q.eq("kind", sp.kind);
  if (sp.status && STATUS[sp.status]) q = q.eq("status", sp.status);
  const { data, count, error } = await q.range(page * PAGE, page * PAGE + PAGE - 1);
  if (error) return <>{header}<ErrorCard /></>;
  const leads = (data ?? []) as unknown as Lead[];

  const [visits, { data: est }] = await Promise.all([
    visitsFor(siteId, new Map(leads.filter((l) => l.visitor_id).map((l) => [l.visitor_id!, new Date(l.ts)])), { maxVisits: 12 }),
    db.from("value_estimates").select("*").eq("industry", site.industry ?? ""),
  ]);
  const place = { industry: site.industry, city: site.city, region: site.region, country: site.country };
  const value = clientValue({ ownerCents: site.avg_client_value_cents, ownerSource: site.value_source, estimates: (est ?? []) as ValueEstimateRow[], place, industryLabel: site.industry ? industryByKey(site.industry)?.label : null, estimateApproved: site.estimate_approved });

  const qs = (k: string, v: string | null) => {
    const p = new URLSearchParams(Object.entries(sp).filter(([, x]) => x != null) as [string, string][]);
    p.delete("page");
    if (v == null) p.delete(k);
    else p.set(k, v);
    const s = p.toString();
    return s ? `?${s}` : "?";
  };
  const chip = (on: boolean) => `inline-flex min-h-11 items-center rounded-control border px-3 text-sm ${on ? "border-sg-signal bg-sg-signal-tint font-semibold text-sg-signal-deep" : "border-sg-line text-sg-ink-2 hover:border-sg-ink-2"}`;
  const fmtValue = (l: Lead) => {
    if (l.status === "won" && l.value_cents != null) return <span title="Real amount">{fmtMoney(l.value_cents, site.currency)}</span>;
    if (l.status === "lost" || l.is_spam || !value) return <span className="text-sg-muted">—</span>;
    return <span title={value.label} className="text-sg-ink-2">~{fmtMoney(value.cents, site.currency)} <span className="text-xs">est.</span></span>;
  };
  const who = (l: Lead) => shortName(l.fields_safe) ?? (l.offline ? "Offline customer" : l.kind === "call" ? "Phone call" : visitorLabel(l.visitor_id));
  const emptyTitle: Record<string, string> = {
    all: "No customers in this period yet", paid: "No paid customers marked yet", booked: "No booked customers yet", waiting: "Nobody waiting",
  };

  return (
    <>
      {header}
      <Card>
        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Kind">
          <Link className={chip(!sp.kind)} href={qs("kind", null)}>All kinds</Link>
          {(["call", "form", "booking"] as const).map((k) => <Link key={k} className={chip(sp.kind === k)} href={qs("kind", k)}>{KINDS[k]}s</Link>)}
          <Link className={chip(showSpam)} href={qs("spam", showSpam ? null : "1")}>{showSpam ? "Showing spam & duplicates" : "Show spam & duplicates"}</Link>
        </div>

        {leads.length === 0 ? (
          <Empty title={count ? "No customers match these filters" : emptyTitle[tab] ?? emptyTitle.all!}>
            {tab === "paid" ? "Mark a customer “Won $” on their journey to record what they paid." : count ? "Try fewer filters." : "When someone taps your phone number, sends a form or books, they appear here within a minute with their whole journey."}
          </Empty>
        ) : (
          <Table head={["Who", "Journey Map", "Started by → closed by", "Status", "Value"]} caption="Customers">
            {leads.map((l) => {
              const v = l.visitor_id ? visits.get(l.visitor_id) ?? [] : [];
              const st = STATUS[l.status] ?? STATUS.unknown!;
              return (
                <tr key={l.id} className={l.is_spam || l.dedupe_of ? "text-sg-muted" : ""}>
                  <Td first>
                    <Link href={withFilters(`/${siteId}/customers/${l.id}`, sp)} className="font-medium underline-offset-4 hover:underline">{who(l)}</Link>
                    <div className="text-xs text-sg-muted">
                      {l.is_soft ? "Booking click (not confirmed)" : KINDS[l.kind] ?? l.kind} · {when(l.ts)}{l.fsa ? ` · ${l.fsa}` : ""}{l.is_spam ? " · spam" : l.dedupe_of ? " · duplicate" : ""}
                    </div>
                  </Td>
                  <Td first><PathChips chips={journeyChips(v, { kind: "lead", lead: l.kind as "call", status: l.status, offline: l.offline, soft: l.is_soft })} /></Td>
                  <Td first>{l.offline ? "Offline" : creditLine(v.map((x) => x.channel))}</Td>
                  <Td first><Pill tone={st.tone}>{st.label}</Pill></Td>
                  <Td>{fmtValue(l)}</Td>
                </tr>
              );
            })}
          </Table>
        )}
        <Pager page={page} total={count ?? 0} sp={sp} />
        <p className="mt-4 text-xs text-sg-muted">
          Each row is one journey. Started by = the first place they came from; closed by = the last before they reached out.
          {value ? ` “~ est.” values use ${value.label} (${value.source}).` : ""} Replying to customers happens in your phone, inbox or CRM; Sigmere only records the journey.
        </p>
      </Card>
    </>
  );
}

function Pill({ tone, children }: { tone: keyof typeof TONE; children: React.ReactNode }) {
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${TONE[tone]}`}>{children}</span>;
}

function Pager({ page, total, sp }: { page: number; total: number; sp: Record<string, string | undefined> }) {
  if (total <= PAGE) return null;
  const href = (p: number) => {
    const q = new URLSearchParams(Object.entries(sp).filter(([, x]) => x != null) as [string, string][]);
    q.set("page", String(p));
    return `?${q}`;
  };
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-sm">
      <span className="text-sg-muted">{page * PAGE + 1}–{Math.min((page + 1) * PAGE, total)} of {total}</span>
      {page > 0 && <Link className="min-h-11 content-center underline" href={href(page - 1)}>Newer</Link>}
      {(page + 1) * PAGE < total && <Link className="min-h-11 content-center underline" href={href(page + 1)}>Older</Link>}
    </nav>
  );
}

function ErrorCard() {
  return (
    <Card title="Couldn't load customers">
      <p className="text-sg-ink-2">Something went wrong reading your journeys. Nothing is lost; try again in a minute.</p>
    </Card>
  );
}
