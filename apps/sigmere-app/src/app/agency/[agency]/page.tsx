import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, StatusDot } from "@hntn/sigmere-ui";
import { supabaseServer } from "@hntn/core/supabase/server";
import { Table, Td, Tile } from "@/components/report";
import { PlainShell } from "@/components/PlainShell";
import { AddClient, AttachWorkspace, LetGo } from "../client";

export const dynamic = "force-dynamic";
export const metadata = { title: "All clients · Sigmere" };

const ACC = { accurate: "Accurate ✓", degraded: "Accuracy slipped", checking: "Checking" } as const;
const tagTone = (s: string) => (s === "live" ? ("ok" as const) : s === "silent" ? ("bad" as const) : s === "paused" ? ("warn" as const) : ("off" as const));
const tagLabel = (s: string) => ({ live: "Tag live", silent: "Tag silent", paused: "Paused", waiting_for_tag: "No tag yet" })[s] ?? s;

/** All clients (spec 8.4): what needs you, who's accurate, results sent back, one row per client site. */
export default async function AgencyPage({ params }: { params: Promise<{ agency: string }> }) {
  const { agency } = await params;
  if (!/^[0-9a-f-]{36}$/.test(agency)) notFound();
  const db = await supabaseServer();
  const { data: ag } = await db.from("workspaces").select("id, name, kind").eq("id", agency).maybeSingle();
  if (!ag || ag.kind !== "agency") notFound();
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();

  const { data: clients } = await db.from("workspaces").select("id, name").eq("parent_workspace_id", agency).order("name");
  const ids = (clients ?? []).map((c) => c.id as string);
  const { data: sites } = ids.length ? await db.from("sites").select("id, workspace_id, domain, status, accuracy_state, last_heartbeat_at").in("workspace_id", ids) : { data: [] };
  const rows = await Promise.all((sites ?? []).map(async (s) => {
    const good = () => db.from("leads").select("id", { count: "exact", head: true }).eq("site_id", s.id).gte("ts", since).eq("is_test", false).eq("is_spam", false).is("dedupe_of", null);
    const [leads, booked, alerts, sent, acc] = await Promise.all([
      good(),
      good().in("status", ["booked", "showed", "won"]),
      db.from("alerts").select("title, severity").eq("site_id", s.id).is("resolved_at", null).order("opened_at", { ascending: false }),
      db.from("conversion_uploads").select("id", { count: "exact", head: true }).eq("site_id", s.id).eq("status", "sent").in("stage", ["booked", "showed", "won"]).gte("sent_at", since),
      db.from("accuracy_days").select("metrics").eq("site_id", s.id).order("day", { ascending: false }).limit(1).maybeSingle(),
    ]);
    const captured = (acc.data?.metrics as { rates?: { captured?: number | null } } | undefined)?.rates?.captured ?? null;
    const client = (clients ?? []).find((c) => c.id === s.workspace_id)!;
    const next = s.status === "waiting_for_tag" ? "Install the tag" : alerts.data?.[0]?.title ?? (s.accuracy_state === "checking" ? "Connect a lead source to prove accuracy" : "—");
    return { site: s, client, leads: leads.count ?? 0, booked: booked.count ?? 0, alerts: alerts.data?.length ?? 0, sent: sent.count ?? 0, captured, next };
  }));
  rows.sort((a, b) => b.alerts - a.alerts || b.leads - a.leads || a.site.domain.localeCompare(b.site.domain));
  const clientsWithoutSite = (clients ?? []).filter((c) => !(sites ?? []).some((s) => s.workspace_id === c.id));

  // businesses this person owns directly that could join the agency
  const { data: { user } } = await db.auth.getUser();
  const { data: owned } = await db.from("members").select("workspace_id").eq("user_id", user!.id).eq("role", "owner");
  const { data: attachable } = (owned ?? []).length
    ? await db.from("workspaces").select("id, name").in("id", (owned ?? []).map((o) => o.workspace_id as string)).eq("kind", "business").is("parent_workspace_id", null)
    : { data: [] };

  const accurate = rows.filter((r) => r.site.accuracy_state === "accurate").length;
  const needs = rows.reduce((n, r) => n + r.alerts, 0);
  const sentTotal = rows.reduce((n, r) => n + r.sent, 0);

  return (
    <PlainShell back="/" title="All clients" sub={ag.name as string} links={[{ href: `/agency/${agency}/settings`, label: "White-label" }, { href: `/developers/${agency}`, label: "Developers" }]}>
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Tile label="Needs you" text={String(needs)} note={needs ? "open alerts across clients" : "nothing open"} />
        <Tile label="Accurate" text={rows.length ? `${accurate} of ${rows.length}` : "—"} note={rows.length ? "clients whose numbers are proven" : "add a client to start"} />
        <Tile label="Booked jobs sent back" text={rows.length ? String(sentTotal) : "—"} note="to Google Ads, last 30 days" />
      </div>

      <Card title="Clients" className="mb-4">
        {rows.length === 0 && clientsWithoutSite.length === 0 ? <p className="text-sm text-sg-muted">No clients yet. Add one below, or bring in a business you already set up.</p> : (
          <Table head={["Client", "Tag", "Accuracy", "Leads (30 d)", "Booked", "Needs you", "Next step", ""]}>
            {rows.map((r) => (
              <tr key={r.site.id as string}>
                <Td first><Link href={`/${r.site.id}/overview`} className="font-medium text-sg-signal-deep underline underline-offset-4">{r.client.name as string}</Link><div className="text-xs text-sg-muted">{r.site.domain as string}</div></Td>
                <Td><StatusDot tone={tagTone(r.site.status as string)} label={tagLabel(r.site.status as string)} /></Td>
                <Td>{ACC[r.site.accuracy_state as keyof typeof ACC]}{r.captured != null && <div className="text-xs text-sg-muted">{Math.floor(r.captured * 100)}% of leads captured</div>}</Td>
                <Td>{r.leads}</Td>
                <Td>{r.booked}</Td>
                <Td>{r.alerts || "—"}</Td>
                <Td>{r.next}</Td>
                <Td><LetGo agency={agency} ws={r.client.id as string} name={r.client.name as string} /></Td>
              </tr>
            ))}
            {clientsWithoutSite.map((c) => (
              <tr key={c.id as string}><Td first>{c.name as string}</Td><Td>—</Td><Td>—</Td><Td>—</Td><Td>—</Td><Td>—</Td><Td>Add a website</Td><Td><LetGo agency={agency} ws={c.id as string} name={c.name as string} /></Td></tr>
            ))}
          </Table>
        )}
        <p className="mt-3 text-xs text-sg-muted">Sorted by what needs you, then by leads. Leads leave out tests, spam and duplicates. Cost per booked job and the local benchmark per client come with the reports phase.</p>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Add a client"><AddClient agency={agency} /></Card>
        <Card title="Bring in a business you already run">
          {(attachable ?? []).length ? <AttachWorkspace agency={agency} options={(attachable ?? []).map((w) => ({ id: w.id as string, name: w.name as string }))} />
            : <p className="text-sm text-sg-muted">None to bring in: you don't own any other business workspace outside an agency.</p>}
        </Card>
      </div>
    </PlainShell>
  );
}
