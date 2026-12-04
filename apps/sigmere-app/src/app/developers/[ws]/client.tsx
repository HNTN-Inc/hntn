"use client";
import { useActionState, useState, useTransition } from "react";
import { Button } from "@hntn/sigmere-ui";
import * as A from "./actions";

type R = A.Result;
const input = "min-h-11 rounded-control border border-sg-line bg-sg-surface px-3 text-sm";

export function Secret({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <code className="break-all rounded-control bg-sg-line-soft px-2 py-1 font-mono text-xs">{value}</code>
      <Button type="button" variant="secondary" onClick={() => navigator.clipboard.writeText(value).then(() => setCopied(true))}>{copied ? "Copied" : label}</Button>
    </div>
  );
}

function Status({ r }: { r: R }) {
  return (
    <div role="status" className="min-h-5">
      {r && <p className={`text-sm ${r.ok ? "text-sg-ink-2" : "text-sg-danger"}`}>{r.message}</p>}
      {r?.extra && <Secret value={r.extra} label="Copy client id" />}
      {r?.secret && <Secret value={r.secret} />}
    </div>
  );
}

export function KeyForm({ ws, scopes }: { ws: string; scopes: { key: string; label: string; on: boolean }[] }) {
  const [r, action, pending] = useActionState(A.createKey.bind(null, ws), null);
  return (
    <form action={action} className="flex flex-col gap-2">
      <label htmlFor="key-name" className="text-sm font-medium">Name</label>
      <input id="key-name" name="name" required maxLength={80} placeholder="Hinton HQ" className={input} />
      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm font-medium">It may</legend>
        {scopes.map((s) => (
          <label key={s.key} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="scope" value={s.key} defaultChecked={s.on} className="size-4" />{s.label}</label>
        ))}
      </fieldset>
      <div><Button variant="primary" disabled={pending}>{pending ? "Creating…" : "Create key"}</Button></div>
      <Status r={r} />
    </form>
  );
}

export function WebhookForm({ ws, events, apps }: { ws: string; events: { key: string; label: string }[]; apps: { id: string; name: string }[] }) {
  const [r, action, pending] = useActionState(A.addWebhook.bind(null, ws), null);
  return (
    <form action={action} className="flex flex-col gap-2">
      <label htmlFor="wh-url" className="text-sm font-medium">Address (https)</label>
      <input id="wh-url" name="url" type="url" required placeholder="https://app.youragency.com/sigmere/webhook" className={input} />
      <label htmlFor="wh-desc" className="text-sm font-medium">Note (optional)</label>
      <input id="wh-desc" name="description" maxLength={120} className={input} />
      {apps.length > 0 && (
        <>
          <label htmlFor="wh-app" className="text-sm font-medium">Send events from</label>
          <select id="wh-app" name="app" className={input}>
            <option value="">This workspace{"" /* and clients, for an agency */}</option>
            {apps.map((a) => <option key={a.id} value={a.id}>Every business connected to {a.name}</option>)}
          </select>
        </>
      )}
      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm font-medium">Events</legend>
        {events.map((e) => (
          <label key={e.key} className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" name="event" value={e.key} defaultChecked className="mt-1 size-4" /><span><code className="font-mono text-xs">{e.key}</code> · {e.label}</span></label>
        ))}
      </fieldset>
      <div><Button variant="secondary" disabled={pending}>{pending ? "Adding…" : "Add webhook"}</Button></div>
      <Status r={r} />
    </form>
  );
}

export function AppForm({ ws }: { ws: string }) {
  const [r, action, pending] = useActionState(A.registerApp.bind(null, ws), null);
  return (
    <form action={action} className="flex flex-col gap-2">
      <label htmlFor="app-name" className="text-sm font-medium">App name (what businesses see)</label>
      <input id="app-name" name="name" required maxLength={80} placeholder="Hinton Ad" className={input} />
      <label htmlFor="app-uris" className="text-sm font-medium">Redirect addresses, one per line</label>
      <textarea id="app-uris" name="redirect_uris" required rows={2} placeholder="https://app.youragency.com/sigmere/callback" className={`${input} py-2 font-mono`} />
      <div><Button variant="secondary" disabled={pending}>{pending ? "Registering…" : "Register app"}</Button></div>
      <Status r={r} />
    </form>
  );
}

/** A row's buttons: run an action, show its result (and any one-time secret) under the row. */
export function RowActions({ items }: { items: { label: string; confirm?: string; run: () => Promise<R> }[] }) {
  const [pending, start] = useTransition();
  const [r, setR] = useState<R>(null);
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {items.map((i) => (
          <Button key={i.label} type="button" variant="secondary" disabled={pending} onClick={() => (!i.confirm || confirm(i.confirm)) && start(async () => setR(await i.run()))}>{i.label}</Button>
        ))}
      </div>
      <Status r={r} />
    </div>
  );
}
