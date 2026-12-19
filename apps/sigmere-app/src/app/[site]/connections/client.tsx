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

export function Ga4PropertyPicker({ siteId, properties }: { siteId: string; properties: { id: string; name: string; account: string }[] }) {
  const { pending, run, Status } = useRun();
  return (
    <div>
      <ul className="flex flex-col divide-y divide-sg-line-soft">
        {properties.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 py-2">
            <span className="font-medium">{p.name || "Unnamed property"}</span>
            <span className="text-xs text-sg-muted">{p.account} · {p.id}</span>
            <Button className="ml-auto" variant="secondary" disabled={pending} onClick={() => run(() => A.pickGa4Property(siteId, p.id))}>Use this property</Button>
          </li>
        ))}
      </ul>
      <Status />
    </div>
  );
}

export function Ga4EventPicker({ siteId, events, suggested, current }: { siteId: string; events: { name: string; count: number }[]; suggested: string[]; current?: string }) {
  const { pending, run, Status } = useRun();
  const [custom, setCustom] = useState("");
  const top = suggested.length ? events.filter((e) => suggested.includes(e.name)).sort((a, b) => suggested.indexOf(a.name) - suggested.indexOf(b.name)) : [];
  const rest = events.filter((e) => !suggested.includes(e.name));
  const Row = ({ e, hint }: { e: { name: string; count: number }; hint?: boolean }) => (
    <li className="flex flex-wrap items-center gap-3 py-2">
      <span className="font-mono text-sm">{e.name}</span>
      <span className="text-xs text-sg-muted">{e.count.toLocaleString("en-CA")} in 90 days{hint ? " · looks like a booking" : ""}{current === e.name ? " · counting now" : ""}</span>
      <Button className="ml-auto" variant={hint ? "primary" : "secondary"} disabled={pending || current === e.name} onClick={() => run(() => A.setGa4BookingEvent(siteId, e.name))}>Count as booking</Button>
    </li>
  );
  return (
    <div>
      {top.length > 0 && <ul className="flex flex-col divide-y divide-sg-line-soft">{top.map((e) => <Row key={e.name} e={e} hint />)}</ul>}
      {rest.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm text-sg-ink-2">Other events ({rest.length})</summary>
          <ul className="flex flex-col divide-y divide-sg-line-soft">{rest.slice(0, 40).map((e) => <Row key={e.name} e={e} />)}</ul>
        </details>
      )}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm">
          <span>Or type the event name</span>
          <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="booking_complete" autoComplete="off" className="min-h-11 rounded-control border border-sg-line bg-sg-surface px-3 font-mono text-sm" />
        </label>
        <Button variant="secondary" disabled={pending || !custom.trim()} onClick={() => run(() => A.setGa4BookingEvent(siteId, custom))}>Use it</Button>
      </div>
      <Status />
    </div>
  );
}

export function Ga4Buttons({ siteId, canChange }: { siteId: string; canChange: boolean }) {
  const { pending, run, Status } = useRun();
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {canChange && <a href={`?ga4=event`} className="inline-flex min-h-11 items-center rounded-button border border-sg-line px-4 text-sm font-semibold hover:bg-sg-line-soft">Change booking event</a>}
        <Button variant="secondary" disabled={pending} onClick={() => confirm("Disconnect Google Analytics? Saved access is deleted; bookings already counted stay.") && run(() => A.disconnect(siteId, "google_analytics"))}>Disconnect</Button>
      </div>
      <Status />
    </div>
  );
}

export function BookingClicksToggle({ siteId, on }: { siteId: string; on: boolean }) {
  const { pending, run, Status } = useRun();
  return (
    <div>
      <Button variant={on ? "secondary" : "primary"} disabled={pending}
        onClick={() => (on ? confirm("Stop counting booking clicks as leads? Unconfirmed ones without an outcome are removed from your leads.") : true) && run(() => A.setBookingClicksAsLeads(siteId, !on))}>
        {pending ? "Working…" : on ? "Turn off" : "Turn on"}
      </Button>
      <Status />
    </div>
  );
}

export function MetaAccountPicker({ siteId, accounts }: { siteId: string; accounts: { id: string; name: string; business: string | null; status: string | null }[] }) {
  const { pending, run, Status } = useRun();
  return (
    <div>
      <ul className="flex flex-col divide-y divide-sg-line-soft">
        {accounts.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-3 py-2">
            <span className="font-medium">{a.name || "Unnamed account"}</span>
            <span className="font-mono text-xs text-sg-muted">{a.id}{a.business ? ` · ${a.business}` : ""}{a.status && a.status !== "active" ? ` · ${a.status}` : ""}</span>
            <Button className="ml-auto" variant="secondary" disabled={pending} onClick={() => run(() => A.pickMetaAccount(siteId, a.id))}>Use this account</Button>
          </li>
        ))}
      </ul>
      <Status />
    </div>
  );
}

export function MetaButtons({ siteId }: { siteId: string }) {
  const { pending, run, Status } = useRun();
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={pending} onClick={() => run(() => A.syncNow(siteId))}>{pending ? "Working…" : "Sync now"}</Button>
        <Button variant="secondary" disabled={pending} onClick={() => confirm("Unlink this Meta ad account? Spend already read stays.") && run(() => A.disconnect(siteId, "meta"))}>Unlink</Button>
      </div>
      <Status />
    </div>
  );
}
