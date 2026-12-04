"use client";
import { useActionState, useState } from "react";
import { Button } from "@hntn/sigmere-ui";
import { decideDomain, leaveAgency, saveAllowedDomains, saveCrossDomains, saveSpend, type FormState } from "./actions";

const INIT: FormState = { ok: null, message: "" };

export function SpendForm({ siteId, months, platforms, existing }: {
  siteId: string;
  months: { value: string; label: string }[];
  platforms: { key: string; label: string }[];
  existing: Record<string, Record<string, number>>;
}) {
  const [month, setMonth] = useState(months[0]!.value);
  const [state, action, pending] = useActionState(saveSpend.bind(null, siteId), INIT);
  const cur = existing[month] ?? {};
  return (
    <form action={action} className="flex flex-col gap-3" key={month}>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Month</span>
        <select name="month" value={month} onChange={(e) => setMonth(e.target.value)} className="min-h-11 max-w-xs rounded-control border border-sg-line bg-sg-surface px-3">
          {months.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        {platforms.map((p) => (
          <label key={p.key} className="flex flex-col gap-1 text-sm">
            <span>{p.label}</span>
            <input name={p.key} inputMode="decimal" defaultValue={cur[p.key] != null ? String(cur[p.key]! / 100) : ""} placeholder="Dollars, like 1500" className="min-h-11 rounded-control border border-sg-line px-3" />
          </label>
        ))}
      </div>
      <div><Button type="submit" variant="primary" disabled={pending}>{pending ? "Saving…" : "Save spend"}</Button></div>
      <p role="status" className={`min-h-5 text-sm ${state.ok === false ? "text-sg-danger" : "text-sg-ink-2"}`}>{state.message}</p>
    </form>
  );
}

export function CrossDomainForm({ siteId, domains }: { siteId: string; domains: string[] }) {
  const [state, action, pending] = useActionState(saveCrossDomains.bind(null, siteId), INIT);
  return (
    <form action={action} className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Other domains you own</span>
        <span className="text-sg-ink-2">Booking tool or second site, one per line (e.g. yourclinic.janeapp.com).</span>
        <textarea name="domains" rows={3} defaultValue={domains.join("\n")} className="rounded-control border border-sg-line p-3 font-mono text-sm" />
      </label>
      <div><Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save domains"}</Button></div>
      <p role="status" className={`min-h-5 text-sm ${state.ok === false ? "text-sg-danger" : "text-sg-ink-2"}`}>{state.message}</p>
    </form>
  );
}

export function AllowedDomainsForm({ siteId, domains, main }: { siteId: string; domains: string[]; main: string }) {
  const [state, action, pending] = useActionState(saveAllowedDomains.bind(null, siteId), INIT);
  const extra = domains.filter((d) => d !== main && d !== `www.${main}`);
  return (
    <form action={action} className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Allowed domains</span>
        <span className="text-sg-ink-2">{main} and its subdomains are always allowed. Add landing-page, booking or shop domains, one per line.</span>
        <textarea name="domains" rows={3} defaultValue={extra.join("\n")} placeholder="lp.yourclinic.ca" className="rounded-control border border-sg-line p-3 font-mono text-sm" />
      </label>
      <div><Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save allowed domains"}</Button></div>
      <p role="status" className={`min-h-5 text-sm ${state.ok === false ? "text-sg-danger" : "text-sg-ink-2"}`}>{state.message}</p>
    </form>
  );
}

export function UnverifiedQueue({ siteId, rows }: { siteId: string; rows: { hostname: string; hits: number; last_seen: string; example_path: string | null }[] }) {
  const [msg, setMsg] = useState<FormState | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const go = async (host: string, approve: boolean) => { setPending(host); setMsg(await decideDomain(siteId, host, approve)); setPending(null); };
  return (
    <div>
      <h3 className="text-sm font-medium">Unverified domains</h3>
      <p className="text-sm text-sg-ink-2">Your tag ran on these sites. Nothing from them is counted until you add them (this stops copied tags and staging sites).</p>
      <ul className="mt-2 flex flex-col divide-y divide-sg-line-soft">
        {rows.map((r) => (
          <li key={r.hostname} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="text-sm">Seen on <b className="font-mono">{r.hostname}</b>{r.example_path ? <span className="text-sg-muted"> ({r.example_path})</span> : null}. Add it? <span className="text-xs text-sg-muted">{r.hits} visit batches ignored</span></span>
            <span className="flex gap-2">
              <Button type="button" disabled={pending === r.hostname} onClick={() => go(r.hostname, true)}>Add it</Button>
              <Button type="button" variant="quiet" disabled={pending === r.hostname} onClick={() => go(r.hostname, false)}>Ignore</Button>
            </span>
          </li>
        ))}
      </ul>
      <p role="status" className={`min-h-5 text-sm ${msg && !msg.ok ? "text-sg-danger" : "text-sg-ink-2"}`}>{msg?.message}</p>
    </div>
  );
}

export function LeaveAgency({ siteId, agency }: { siteId: string; agency: string }) {
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <div className="mt-2">
      <Button variant="secondary" disabled={pending} onClick={async () => {
        if (!confirm(`Remove ${agency}'s access to this workspace? Your data stays with you.`)) return;
        setPending(true); setMsg(await leaveAgency(siteId)); setPending(false);
      }}>Leave {agency}</Button>
      <p role="status" className={`mt-2 min-h-5 text-sm ${msg && !msg.ok ? "text-sg-danger" : "text-sg-ink-2"}`}>{msg?.message}</p>
    </div>
  );
}
