import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, fmtMoney } from "@hntn/sigmere-ui";
import { CHANNEL_LABELS, channelLabel, clientValue, industryByKey, parseRange, type ValueEstimateRow } from "@hntn/sigmere";
import { supabaseServer } from "@hntn/core/supabase/server";
import { siteDetail } from "@/lib/site-detail";
import { Empty, PageTitle, Table, Td } from "@/components/report";

export const dynamic = "force-dynamic";

const KINDS: Record<string, string> = { call: "Call", form: "Form", booking: "Booking", chat: "Chat", other: "Other" };
const STATUS: Record<string, string> = { new: "New", booked: "Booked", showed: "Showed", won: "Won", lost: "Not a fit", unknown: "Unknown" };
const PAGE = 100;

type Lead = {
  id: string; ts: string; kind: string; status: string; is_spam: boolean; spam_reason: string | null; dedupe_of: string | null; is_test: boolean;
  fsa: string | null; value_cents: number | null; outcome_source: string; session_id: string | null;
  last_touch: { source: { channel: string } | null } | null;
};

export default async function LeadsPage({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { site: siteId } = await params;
  const sp = await searchParams;
  const site = await siteDetail(siteId);
  if (!site) notFound();
  const range = parseRange(sp);
  const page = Math.max(0, Number(sp.page ?? 0) || 0);
  const showSpam = sp.spam === "1";

  const db = await supabaseServer();
  let q = db
    .from("leads")
    .select("id, ts, kind, status, is_spam, spam_reason, dedupe_of, is_test, fsa, value_cents, outcome_source, session_id, last_touch:touches!leads_last_touch_id_fkey(source:sources(channel))", { count: "exact" })
    .eq("site_id", siteId)
    .eq("is_test", false)
    .gte("ts", range.from.toISOString())
    .order("ts", { ascending: false });
  if (!showSpam) q = q.eq("is_spam", false).is("dedupe_of", null);
  if (sp.kind && KINDS[sp.kind]) q = q.eq("kind", sp.kind);
  if (sp.status && STATUS[sp.status]) q = q.eq("status", sp.status);
  const { data, count, error } = await q.range(page * PAGE, page * PAGE + PAGE - 1);
  if (error) throw new Error(error.message);
  let leads = (data ?? []) as unknown as Lead[];
  if (sp.source) leads = leads.filter((l) => (l.last_touch?.source?.channel ?? "direct") === sp.source);

  const sessionIds = [...new Set(leads.map((l) => l.session_id).filter(Boolean))] as string[];
  const [{ data: sessions }, { data: est }] = await Promise.all([
    sessionIds.length ? db.from("sessions").select("id, landing_path").eq("site_id", siteId).in("id", sessionIds) : Promise.resolve({ data: [] }),
    db.from("value_estimates").select("*").eq("industry", site.industry ?? ""),
  ]);
  const landing = new Map((sessions ?? []).map((s) => [s.id as string, s.landing_path as string | null]));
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
    if (l.status === "won" && l.value_cents != null) return <span title="Won $ · real">{fmtMoney(l.value_cents, site.currency)}</span>;
    if (l.status === "lost" || l.is_spam || !value) return <span className="text-sg-muted">—</span>;
    return <span title={value.label} className="text-sg-ink-2">~{fmtMoney(value.cents, site.currency)} <span className="text-xs">est.</span></span>;
  };

  return (
    <>
      <PageTitle title="Leads" sub={`Last ${range.days} days · calls tapped, forms sent and bookings, from the Sigmere tag`} />
      <Card>
        <div className="mb-4 flex flex-col gap-2">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Kind">
            <Link className={chip(!sp.kind)} href={qs("kind", null)}>All kinds</Link>
            {Object.entries(KINDS).slice(0, 3).map(([k, l]) => <Link key={k} className={chip(sp.kind === k)} href={qs("kind", k)}>{l}s</Link>)}
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Status">
            <Link className={chip(!sp.status)} href={qs("status", null)}>Any status</Link>
            {["new", "booked", "won", "lost"].map((k) => <Link key={k} className={chip(sp.status === k)} href={qs("status", k)}>{STATUS[k]}</Link>)}
            <Link className={chip(showSpam)} href={qs("spam", showSpam ? null : "1")}>{showSpam ? "Hiding nothing" : "Show spam & duplicates"}</Link>
          </div>
          <form className="flex flex-wrap items-center gap-2" action="">
            {Object.entries(sp).filter(([k, v]) => k !== "source" && k !== "page" && v != null).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
            <label htmlFor="source" className="text-sm text-sg-ink-2">Source</label>
            <select id="source" name="source" defaultValue={sp.source ?? ""} className="min-h-11 rounded-control border border-sg-line bg-sg-surface px-3 text-sm">
              <option value="">All sources</option>
              {Object.entries(CHANNEL_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <button className="min-h-11 rounded-button border border-sg-line px-3 text-sm">Apply</button>
          </form>
        </div>

        {leads.length === 0 ? (
          <Empty title={count ? "No leads match these filters" : "No leads in this period yet"}>
            {count ? "Try fewer filters." : "When someone taps your phone number, sends a form or books, it appears here within a minute with where they came from."}
          </Empty>
        ) : (
          <Table head={["When", "Kind", "Source", "Landing page", "Area", "Status", "Value"]} caption="Leads">
            {leads.map((l) => (
              <tr key={l.id} className={l.is_spam || l.dedupe_of ? "text-sg-muted" : ""}>
                <Td first>
                  <Link href={`/${siteId}/leads/${l.id}`} className="underline-offset-4 hover:underline">
                    {new Date(l.ts).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: site.timezone })}
                  </Link>
                </Td>
                <Td first>{KINDS[l.kind] ?? l.kind}{l.is_spam ? " · spam" : l.dedupe_of ? " · duplicate" : ""}</Td>
                <Td first>{channelLabel(l.last_touch?.source?.channel ?? "direct")}</Td>
                <Td first className="max-w-[12rem] truncate">{(l.session_id && landing.get(l.session_id)) ?? "—"}</Td>
                <Td first>{l.fsa ?? "—"}</Td>
                <Td first>{STATUS[l.status] ?? l.status}</Td>
                <Td>{fmtValue(l)}</Td>
              </tr>
            ))}
          </Table>
        )}
        {(count ?? 0) > PAGE && (
          <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-sm">
            <span className="text-sg-muted">{page * PAGE + 1}–{Math.min((page + 1) * PAGE, count ?? 0)} of {count}</span>
            {page > 0 && <Link className="min-h-11 content-center underline" href={`${qs("page", String(page - 1))}`}>Newer</Link>}
            {(page + 1) * PAGE < (count ?? 0) && <Link className="min-h-11 content-center underline" href={`${qs("page", String(page + 1))}`}>Older</Link>}
          </nav>
        )}
        {value && <p className="mt-4 text-xs text-sg-muted">“~ est.” values use {value.label} ({value.source}). Mark a lead “Won $” to record the real amount.</p>}
      </Card>
    </>
  );
}
