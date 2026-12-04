import { notFound } from "next/navigation";
import { Card, StatusDot } from "@hntn/sigmere-ui";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { supabaseServer } from "@hntn/core/supabase/server";
import { EVENTS, SCOPES } from "@hntn/sigmere/integration";
import { Table, Td } from "@/components/report";
import { PlainShell } from "@/components/PlainShell";
import { mySites } from "@/lib/sites";
import * as A from "./actions";
import { AppForm, KeyForm, RowActions, WebhookForm } from "./client";

export const dynamic = "force-dynamic";
export const metadata = { title: "Developers · Sigmere" };

const when = (t: string | null) => (t ? new Date(t).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Toronto" }) : "—");
const DOCS = "https://github.com/HNTN-Inc/hntn/blob/main/docs/API.md";

/** API keys, webhooks, Connect apps and connected apps for one workspace. Owners and admins only. */
export default async function DevelopersPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  if (!/^[0-9a-f-]{36}$/.test(ws)) notFound();
  const db = await supabaseServer();
  const [{ data: canAdmin }, { data: w }] = await Promise.all([db.rpc("can_admin", { ws }), db.from("workspaces").select("id, name, kind").eq("id", ws).maybeSingle()]);
  if (!w) notFound();
  const sites = await mySites();
  const back = w.kind === "agency" ? `/agency/${ws}` : sites.find((s) => s.workspace_id === ws) ? `/${sites.find((s) => s.workspace_id === ws)!.id}/settings` : "/";
  if (!canAdmin) {
    return (
      <Shell back={back} name={w.name as string}>
        <Card title="Owners and admins only"><p className="text-sm text-sg-ink-2">Ask the workspace owner for access to API keys and webhooks.</p></Card>
      </Shell>
    );
  }
  const [keys, endpoints, apps] = await Promise.all([
    db.from("api_tokens").select("id, kind, name, prefix, scopes, integration_id, created_at, last_used_at, revoked_at").eq("workspace_id", ws).order("created_at", { ascending: false }),
    db.from("webhook_endpoints").select("id, url, events, description, enabled, failing_since, disabled_reason, integration_id, created_at").eq("workspace_id", ws).order("created_at"),
    db.from("integrations").select("id, name, client_id, redirect_uris, created_at, revoked_at").eq("workspace_id", ws).order("created_at"),
  ]);
  const epIds = (endpoints.data ?? []).map((e) => e.id as string);
  const { data: deliveries } = epIds.length
    ? await db.from("webhook_deliveries").select("endpoint_id, event, status, attempts, last_code, last_error, created_at").in("endpoint_id", epIds).order("created_at", { ascending: false }).limit(100)
    : { data: [] };
  const apiKeys = (keys.data ?? []).filter((k) => k.kind === "key");
  const connected = (keys.data ?? []).filter((k) => k.kind === "connect" && !k.revoked_at);
  // connected apps can belong to another workspace (the agency), so their names come from the service role
  const appIds = [...new Set(connected.map((k) => k.integration_id as string))];
  const { data: appRows } = appIds.length ? await supabaseAdmin().from("integrations").select("id, name, workspace_id, revoked_at").in("id", appIds) : { data: [] };
  const appName = new Map((appRows ?? []).map((a) => [a.id as string, a.name as string]));
  const myApps = (apps.data ?? []).filter((a) => !a.revoked_at);
  const scopeChoices = Object.entries(SCOPES).filter(([k]) => w.kind === "agency" || k !== "write:clients").map(([key, label]) => ({ key, label, on: key !== "write:clients" }));

  return (
    <Shell back={back} name={w.name as string}>
      <p className="mb-4 text-sm text-sg-ink-2">
        Connect your own tools to Sigmere. {w.kind === "agency" ? "Keys and webhooks here cover this agency and all its clients." : "Keys and webhooks here cover this workspace."}{" "}
        <a className="font-medium text-sg-signal-deep underline underline-offset-4" href={DOCS}>API reference</a>
      </p>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="API keys" source="Shown once · stored as a fingerprint">
          {apiKeys.length > 0 && (
            <ul className="mb-4 flex flex-col divide-y divide-sg-line-soft">
              {apiKeys.map((k) => (
                <li key={k.id as string} className="flex flex-col gap-1 py-3">
                  <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{k.name as string}</span><code className="font-mono text-xs text-sg-muted">{k.prefix as string}…</code>{k.revoked_at ? <StatusDot tone="off" label="Revoked" /> : <StatusDot tone="ok" label="Active" />}</div>
                  <div className="text-xs text-sg-muted">{(k.scopes as string[]).join(", ")} · made {when(k.created_at as string)} · last used {when(k.last_used_at as string | null)}</div>
                  {!k.revoked_at && <RowActions items={[{ label: "Revoke", confirm: `Revoke “${k.name}”? Anything using it stops working right away.`, run: A.revokeToken.bind(null, ws, k.id as string) }]} />}
                </li>
              ))}
            </ul>
          )}
          <KeyForm ws={ws} scopes={scopeChoices} />
        </Card>

        <Card title="Webhooks" source="Signed · retried for 2 days">
          {(endpoints.data ?? []).length > 0 && (
            <ul className="mb-4 flex flex-col divide-y divide-sg-line-soft">
              {(endpoints.data ?? []).map((e) => {
                const recent = (deliveries ?? []).filter((d) => d.endpoint_id === e.id).slice(0, 5);
                return (
                  <li key={e.id as string} className="flex flex-col gap-1 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="break-all font-mono text-xs">{e.url as string}</code>
                      {e.enabled ? <StatusDot tone={e.failing_since ? "warn" : "ok"} label={e.failing_since ? `Failing since ${when(e.failing_since as string)}` : "On"} /> : <StatusDot tone="off" label="Off" />}
                    </div>
                    <div className="text-xs text-sg-muted">{(e.events as string[]).join(", ")}{e.integration_id ? ` · businesses connected to ${(apps.data ?? []).find((a) => a.id === e.integration_id)?.name ?? "an app"}` : ""}{e.description ? ` · ${e.description}` : ""}</div>
                    {e.disabled_reason && <p className="text-xs text-sg-leak-text">{e.disabled_reason as string}</p>}
                    {recent.length > 0 && (
                      <ul className="text-xs text-sg-ink-2">
                        {recent.map((d, i) => <li key={i}>{when(d.created_at as string)} · {d.event as string} · {d.status === "sent" ? `sent (${d.last_code})` : d.status === "pending" ? `retrying (${d.attempts} tries${d.last_error ? `, ${d.last_error}` : ""})` : `failed${d.last_error ? `: ${d.last_error}` : ""}`}</li>)}
                      </ul>
                    )}
                    <RowActions items={[
                      { label: "Send test", run: A.testWebhook.bind(null, ws, e.id as string) },
                      e.enabled ? { label: "Switch off", run: A.setWebhookOn.bind(null, ws, e.id as string, false) } : { label: "Switch on", run: A.setWebhookOn.bind(null, ws, e.id as string, true) },
                      { label: "New secret", confirm: "Make a new signing secret? The old one stops working now.", run: A.rotateSecret.bind(null, ws, e.id as string) },
                      { label: "Delete", confirm: "Delete this webhook?", run: A.deleteWebhook.bind(null, ws, e.id as string) },
                    ]} />
                  </li>
                );
              })}
            </ul>
          )}
          <WebhookForm ws={ws} events={Object.entries(EVENTS).map(([key, label]) => ({ key, label }))} apps={myApps.map((a) => ({ id: a.id as string, name: a.name as string }))} />
        </Card>

        <Card title="Your Connect apps" source="For agencies and tools businesses approve">
          <p className="mb-3 text-sm text-sg-ink-2">Register an app so businesses can press “Connect Sigmere” in it and approve access from their own Sigmere account. Not needed for your own clients: an agency key already covers them.</p>
          {myApps.length > 0 && (
            <ul className="mb-4 flex flex-col divide-y divide-sg-line-soft">
              {myApps.map((a) => (
                <li key={a.id as string} className="flex flex-col gap-1 py-3">
                  <div className="font-medium">{a.name as string}</div>
                  <div className="text-xs text-sg-muted">client id <code className="font-mono">{a.client_id as string}</code> · back to {(a.redirect_uris as string[]).join(", ")}</div>
                  <RowActions items={[{ label: "Remove app", confirm: `Remove ${a.name}? Every business connected to it is disconnected.`, run: A.removeApp.bind(null, ws, a.id as string) }]} />
                </li>
              ))}
            </ul>
          )}
          <AppForm ws={ws} />
        </Card>

        <Card title="Apps connected to this workspace">
          {connected.length === 0 ? <p className="text-sm text-sg-muted">None. When you approve an app (for example your agency's), it shows here.</p> : (
            <Table head={["App", "Can", "Connected", "Last used", ""]}>
              {connected.map((k) => (
                <tr key={k.id as string}>
                  <Td first>{appName.get(k.integration_id as string) ?? (k.name as string)}</Td>
                  <Td>{(k.scopes as string[]).join(", ")}</Td>
                  <Td>{when(k.created_at as string)}</Td>
                  <Td>{when(k.last_used_at as string | null)}</Td>
                  <Td><RowActions items={[{ label: "Disconnect", confirm: "Disconnect this app? It loses access right away.", run: A.revokeToken.bind(null, ws, k.id as string) }]} /></Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>
    </Shell>
  );
}

function Shell({ back, name, children }: { back: string; name: string; children: React.ReactNode }) {
  return <PlainShell back={back} title="Developers" sub={name}>{children}</PlainShell>;
}
