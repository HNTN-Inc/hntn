import { Card } from "@hntn/sigmere-ui";
import { CAUSE_TEXT, TARGETS, badgeText, type AccuracyState, type MissCause, type Scorecard } from "@hntn/sigmere/accuracy";
import { Table, Td } from "@/components/report";
import { MissedStatus } from "./accuracy-client";

const pct = (r: number | null | undefined, digits = 0) => (r == null ? "—" : `${(r * 100).toFixed(digits)}%`);
const SOURCE: Record<string, string> = { crm: "CRM", inbox: "Lead inbox", owner: "Your weekly count", test: "Test lead" };

/** The scorecard behind the badge. Every "—" says what unlocks it. */
export function AccuracyCard({ state, card, day, timezone }: { state: AccuracyState; card: Scorecard | null; day: string | null; timezone: string }) {
  const noTruth = !card || card.truth === 0;
  const truthNote = noTruth
    ? "Needs a source of real leads: connect your CRM, add the lead inbox, or turn on the weekly count (Connections)."
    : `${card!.captured} of ${card!.truth} real leads${card!.owner ? ` (your count, ${card!.owner.weeks} week${card!.owner.weeks === 1 ? "" : "s"})` : ""}. ${Object.entries(card!.by_source).map(([k, v]) => `${SOURCE[k]}: ${v!.captured}/${v!.truth}`).join(" · ")}`;
  const rows: [string, string, string, boolean | null, string][] = [
    ["Real leads Sigmere counted", `≥${TARGETS.captured * 100}%`, pct(card?.rates.captured), card?.checks.captured ?? null, card && card.truth > 0 && card.truth < 5 ? `${truthNote} Needs at least 5 to judge.` : truthNote],
    ["Leads with a known source", `≥${TARGETS.sourced * 100}%`, pct(card?.rates.sourced), card?.checks.sourced ?? null, card?.leads ? `${card.sourced} of ${card.leads} leads.${card.leads < 5 ? " Needs at least 5 leads to judge." : ""}` : "Needs leads counted by the tag."],
    ["Same lead counted twice", `<${TARGETS.duplicates * 100}%`, pct(card?.rates.duplicates, 1), card?.checks.duplicates ?? null, card?.leads ? `${card.duplicates} of ${card.leads} leads.` : "Needs leads counted by the tag."],
    ["Spam counted as a lead", `<${TARGETS.spamThrough * 100}%`, pct(card?.rates.spam_through, 1), card?.checks.spam_through ?? null, card?.leads ? `${card.spam_through} lead${card.spam_through === 1 ? "" : "s"} you marked as spam afterwards.` : "Needs leads counted by the tag."],
    ["Test lead end to end", "weekly", card?.test_last_ok ? new Date(card.test_last_ok).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: timezone }) : "—", card?.checks.test ?? null, card?.test_last_fail && (!card.test_last_ok || card.test_last_fail > card.test_last_ok) ? "The last test lead didn't arrive." : card?.test_last_ok ? "Last successful test lead. Runs automatically each week once the tag is live." : "Runs automatically each week once the tag is live, or press Send a test lead."],
    ["Visits that can't be measured", "shown, not hidden", pct(card?.rates.unmeasurable), null, card?.sessions ? `${card.unmeasurable_sessions} of ${card.sessions} visits refused tracking on the cookie banner. Their leads still count; their source may not.` : "Needs visits seen by the tag."],
  ];
  return (
    <Card title="Accuracy: is every lead counted?" source={`Last ${card?.window_days ?? 14} days${day ? ` · updated ${day}` : ""} · ground truth: CRM, lead inbox, your weekly count, test leads`}>
      <p className={`mb-3 inline-block rounded-full px-3 py-1 text-sm font-medium ${state === "accurate" ? "bg-sg-signal-tint text-sg-signal-deep" : state === "degraded" ? "bg-sg-leak-tint text-sg-leak-text" : "bg-sg-line-soft text-sg-ink-2"}`}>{badgeText(state, card)}</p>
      <p className="mb-3 text-sm text-sg-ink-2">
        {state === "accurate"
          ? "Every target held for 14 days in a row."
          : state === "degraded"
            ? "A target slipped. Sending results to Google Ads (and later, AI actions) pauses if it isn't fixed within 48 hours."
            : "“Accurate” needs every target held for 14 days in a row. Until then, nothing is sent to Google Ads automatically and AI actions stay off."}
        {" "}Google&apos;s and Meta&apos;s own counts are only compared, never used as the truth.
      </p>
      <Table head={["Measure", "Target", "Now", "Status"]} caption="Accuracy scorecard">
        {rows.map(([k, target, now, ok, note]) => (
          <tr key={k}>
            <Td first><span className="font-medium">{k}</span><span className="block text-xs text-sg-ink-2">{note}</span></Td>
            <Td>{target}</Td>
            <Td className={ok === false ? "text-sg-leak-text" : ""}>{now}</Td>
            <Td>{ok === true ? "✓ Met" : ok === false ? "Missed" : "—"}</Td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

export interface MissedRow { id: string; ts: string; cause: string; status: string; note: string | null; source: string }

export function MissedLog({ rows, timezone, canEdit }: { rows: MissedRow[]; timezone: string; canEdit: boolean }) {
  return (
    <Card title="Missed leads" source="Real leads Sigmere didn't count, last 30 days · newest first">
      {rows.length === 0 ? (
        <p className="text-sm text-sg-ink-2">None found. Each lead from your CRM or lead inbox that Sigmere didn&apos;t count shows here with the likely reason.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-sg-line-soft">
          {rows.map((r) => {
            const c = CAUSE_TEXT[r.cause as MissCause];
            return (
              <li key={r.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:gap-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{c?.title ?? r.cause}</p>
                  <p className="text-sm text-sg-ink-2">{c?.detail}</p>
                  <p className="text-xs text-sg-muted">{new Date(r.ts).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: timezone })} · from {SOURCE[r.source] ?? r.source}{r.note ? ` · “${r.note}”` : ""}</p>
                </div>
                <MissedStatus id={r.id} status={r.status} canEdit={canEdit} />
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
