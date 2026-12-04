"use client";
import { useActionState, useState, useTransition } from "react";
import { Button } from "@hntn/sigmere-ui";
import * as A from "./actions";

type R = { ok: boolean; message: string } | null;

function useRun() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<R>(null);
  const run = (fn: () => Promise<{ ok: boolean; message: string }>) => start(async () => setMsg(await fn()));
  const Status = () => <p role="status" className={`mt-2 min-h-5 text-sm ${msg && !msg.ok ? "text-sg-danger" : "text-sg-ink-2"}`}>{msg?.message}</p>;
  return { pending, run, Status };
}

export function AccountPicker({ siteId, accounts }: { siteId: string; accounts: { id: string; name: string; via: string | null }[] }) {
  const { pending, run, Status } = useRun();
  return (
    <div>
      <ul className="flex flex-col divide-y divide-sg-line-soft">
        {accounts.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-3 py-2">
            <span className="font-medium">{a.name || "Unnamed account"}</span>
            <span className="font-mono text-xs text-sg-muted">{a.id.replace(/^(\d{3})(\d{3})(\d{4})$/, "$1-$2-$3")}{a.via ? " · through a manager account" : ""}</span>
            <Button className="ml-auto" variant="secondary" disabled={pending} onClick={() => run(() => A.pickAccount(siteId, a.id, a.via))}>Use this account</Button>
          </li>
        ))}
      </ul>
      <Status />
    </div>
  );
}

export function AdsButtons({ siteId, uploads, autoTagging, hasAccount }: { siteId: string; uploads: boolean; autoTagging: boolean | undefined; hasAccount: boolean }) {
  const { pending, run, Status } = useRun();
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {hasAccount && !uploads && <Button variant="primary" disabled={pending} onClick={() => run(() => A.approveResultsBack(siteId))}>Approve: send results to Google</Button>}
        {hasAccount && uploads && <Button variant="secondary" disabled={pending} onClick={() => run(() => A.stopResultsBack(siteId))}>Stop sending</Button>}
        {hasAccount && autoTagging === false && <Button variant="secondary" disabled={pending} onClick={() => run(() => A.setAutoTaggingOn(siteId, true))}>Turn on auto-tagging</Button>}
        {hasAccount && <Button variant="secondary" disabled={pending} onClick={() => run(() => A.syncNow(siteId))}>{pending ? "Working…" : "Sync now"}</Button>}
        <Button variant="secondary" disabled={pending} onClick={() => confirm("Disconnect Google Ads? Saved access is deleted; data already synced stays.") && run(() => A.disconnect(siteId, "google_ads"))}>Disconnect</Button>
      </div>
      <Status />
    </div>
  );
}

export function GhlForm({ siteId }: { siteId: string }) {
  const [state, action, pending] = useActionState(A.connectGhl.bind(null, siteId), null);
  return (
    <form action={action} className="flex flex-col gap-2">
      <label className="text-sm font-medium" htmlFor="ghl-loc">Location id</label>
      <input id="ghl-loc" name="location" required autoComplete="off" className="min-h-11 rounded-control border border-sg-line bg-sg-surface px-3 font-mono text-sm" />
      <label className="text-sm font-medium" htmlFor="ghl-token">Private Integration token</label>
      <input id="ghl-token" name="token" type="password" required autoComplete="off" className="min-h-11 rounded-control border border-sg-line bg-sg-surface px-3 font-mono text-sm" />
      <p className="text-xs text-sg-muted">In GoHighLevel: Settings → Private Integrations → new, with read access to Contacts, Opportunities and Locations. The token is kept encrypted on the server and never shown again.</p>
      <div><Button variant="primary" type="submit" disabled={pending}>{pending ? "Checking…" : "Connect GoHighLevel"}</Button></div>
      <p role="status" className={`min-h-5 text-sm ${state && !state.ok ? "text-sg-danger" : "text-sg-ink-2"}`}>{state?.message}</p>
    </form>
  );
}

export function GhlButtons({ siteId }: { siteId: string }) {
  const { pending, run, Status } = useRun();
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={pending} onClick={() => run(() => A.syncNow(siteId))}>Sync now</Button>
        <Button variant="secondary" disabled={pending} onClick={() => confirm("Disconnect GoHighLevel?") && run(() => A.disconnect(siteId, "ghl"))}>Disconnect</Button>
      </div>
      <Status />
    </div>
  );
}

export function OwnerEmailToggle({ siteId, on, ready }: { siteId: string; on: boolean; ready: boolean }) {
  const { pending, run, Status } = useRun();
  return (
    <div>
      <Button variant={on ? "secondary" : "primary"} disabled={pending || (!on && !ready)} onClick={() => run(() => A.setOwnerEmails(siteId, !on))}>{on ? "Turn off" : "Turn on"}</Button>
      <Status />
    </div>
  );
}

export function InboxButton({ siteId }: { siteId: string }) {
  const { pending, run, Status } = useRun();
  return (
    <div>
      <Button variant="primary" disabled={pending} onClick={() => run(() => A.createInbox(siteId))}>Create my lead inbox address</Button>
      <Status />
    </div>
  );
}

export function CopyAddress({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="rounded-control bg-sg-line-soft px-2 py-1 font-mono text-sm">{address}</code>
      <Button variant="secondary" onClick={() => navigator.clipboard.writeText(address).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</Button>
    </div>
  );
}

export function OwnerCountToggle({ siteId, on, ready }: { siteId: string; on: boolean; ready: boolean }) {
  const { pending, run, Status } = useRun();
  return (
    <div>
      <Button variant={on ? "secondary" : "primary"} disabled={pending || (!on && !ready)} onClick={() => run(() => A.setOwnerCounts(siteId, !on))}>{on ? "Turn off" : "Turn on"}</Button>
      <Status />
    </div>
  );
}
