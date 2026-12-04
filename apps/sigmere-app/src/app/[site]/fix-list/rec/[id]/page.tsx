import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionBadge, Card, fmtMoney } from "@hntn/sigmere-ui";
import { AREA_ACTIONS, type AreaAction } from "@hntn/sigmere";
import { supabaseServer } from "@hntn/core/supabase/server";
import { siteDetail } from "@/lib/site-detail";
import { Table, Td } from "@/components/report";
import { ApplyInGoogleAds, RecDecision } from "../../client";
import type { ApplyCheck } from "../../actions";

export const dynamic = "force-dynamic";

interface Change { code: string; action: string; change: string; spend_cents: number; customers: number; gap_pts: number }
const STATUS: Record<string, string> = { open: "Waiting for you", approved: "Approved, not applied yet", skipped: "Skipped", snoozed: "Snoozed", applied: "Applied", undone: "Undone" };

/** Preview of one drafted recommendation: what would change, why, and the owner's decision. */
export default async function RecommendationPage({ params }: { params: Promise<{ site: string; id: string }> }) {
  const { site: siteId, id } = await params;
  const site = await siteDetail(siteId);
  if (!site) notFound();
  const db = await supabaseServer();
  const [{ data: canAdmin }, { data: conn }] = await Promise.all([
    db.rpc("can_admin", { ws: site.workspace_id }),
    db.from("connections").select("status, external_account_id").eq("site_id", siteId).eq("provider", "google_ads").maybeSingle(),
  ]);
  const { data: rec } = await db.from("recommendations").select("id, kind, title, why, impact, payload, status, decided_at, snooze_until, created_at").eq("site_id", siteId).eq("id", id).maybeSingle();
  if (!rec) notFound();
  const money = (c: number) => fmtMoney(c, site.currency);
  const payload = (rec.payload ?? {}) as { platform?: string; changes?: Change[]; range?: { from: string; to: string }; check?: ApplyCheck; applied?: { at: string; ops: { label: string }[] } };
  const impact = (rec.impact ?? {}) as { cents_month?: number; source?: string };
  const changes = payload.changes ?? [];
  const area = String(rec.kind).startsWith("area_shift");
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric", timeZone: site.timezone });
  const isAction = (a: string): a is AreaAction => a in AREA_ACTIONS;

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Breadcrumb" className="text-sm"><Link href={`/${siteId}/fix-list`} className="text-sg-signal-deep underline underline-offset-4">Fix list</Link> <span className="text-sg-muted">› Recommendation</span></nav>
      <header className="flex flex-col gap-1">
        <p className="text-sm text-sg-muted">{STATUS[rec.status as string] ?? rec.status}{rec.status === "snoozed" && rec.snooze_until ? ` until ${day(rec.snooze_until as string)}` : ""} · drafted {day(rec.created_at as string)}</p>
        <h1 className="font-display text-2xl font-semibold">{rec.title as string}</h1>
        {rec.why && <p className="text-sg-ink-2">{rec.why as string}</p>}
      </header>

      <Card title="At stake" source={impact.source ?? "Sigmere"}>
        <p className="font-display text-3xl font-semibold text-sg-leak-text">{impact.cents_month ? `~${money(impact.cents_month)}/mo` : "—"}</p>
        <p className="mt-1 text-sm text-sg-ink-2">{area ? "Spend a month in areas that brought no customers in the period below. An estimate (~), from your own Google Ads location report." : "Estimated from your own data."}</p>
        {payload.range && <p className="mt-1 text-xs text-sg-muted">Period: {day(payload.range.from)} – {day(payload.range.to)}</p>}
      </Card>

      {changes.length > 0 && (
        <Card title="What would change" source={payload.platform === "google_ads" ? "Google Ads location targeting" : undefined}>
          <Table head={["Area", "Action", "Change", "Spend", "Customers", "Gap"]} caption="Proposed changes, one per area">
            {changes.map((c) => (
              <tr key={c.code}>
                <Td first><Link href={`/${siteId}/sources?tab=map&pick=${c.code}`} className="font-mono font-semibold underline-offset-4 hover:underline">{c.code}</Link></Td>
                <Td first>{isAction(c.action) ? <ActionBadge action={c.action} /> : c.action}</Td>
                <Td first>{c.change}</Td>
                <Td>{money(c.spend_cents)}</Td>
                <Td>{c.customers}</Td>
                <Td>{`${c.gap_pts > 0 ? "+" : ""}${c.gap_pts} pts`}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      <Card title="Your decision">
        <RecDecision siteId={siteId} id={rec.id as string} status={rec.status as string} />
        <p className="mt-2 text-xs text-sg-muted">
          Approving records your OK in History. It doesn&apos;t change your ad account: applying is a separate step below, with Google checking it first. Every change can be undone.
        </p>
      </Card>

      {area && ["approved", "applied"].includes(rec.status as string) && (
        <Card title="Apply in Google Ads" source="Google Ads location targeting">
          <ApplyInGoogleAds siteId={siteId} id={rec.id as string} status={rec.status as string}
            canApply={!!canAdmin && conn?.status === "active" && !!conn.external_account_id}
            check={payload.check ?? null} applied={payload.applied ?? null} />
          <p className="mt-2 text-xs text-sg-muted">Only exclusions (which narrow who sees your ads) and bid adjustments Google actually uses are applied. Adding new areas is never done for you. Undo removes exactly what was added and restores old bid adjustments.</p>
        </Card>
      )}
    </div>
  );
}
