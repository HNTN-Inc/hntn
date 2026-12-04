"use client";
import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { Button } from "@hntn/sigmere-ui";
import * as A from "./actions";

const input = "min-h-11 rounded-control border border-sg-line bg-sg-surface px-3 text-sm";

function Status({ r }: { r: A.Result }) {
  return (
    <p role="status" className={`min-h-5 text-sm ${r && !r.ok ? "text-sg-danger" : "text-sg-ink-2"}`}>
      {r?.message} {r?.href && <Link href={r.href} className="font-medium text-sg-signal-deep underline underline-offset-4">Install the tag</Link>}
    </p>
  );
}

export function CreateAgency() {
  const [r, action, pending] = useActionState(A.createAgency, null);
  return (
    <form action={action} className="flex flex-col gap-2">
      <label htmlFor="ag-name" className="text-sm font-medium">Agency name</label>
      <input id="ag-name" name="name" required maxLength={80} placeholder="Hinton Ad" className={input} />
      <div><Button variant="primary" disabled={pending}>{pending ? "Creating…" : "Create agency workspace"}</Button></div>
      <Status r={r} />
    </form>
  );
}

export function AddClient({ agency }: { agency: string }) {
  const [r, action, pending] = useActionState(A.addClient.bind(null, agency), null);
  return (
    <form action={action} className="flex flex-col gap-2">
      <label htmlFor="cl-name" className="text-sm font-medium">Business name</label>
      <input id="cl-name" name="name" required maxLength={120} className={input} />
      <label htmlFor="cl-web" className="text-sm font-medium">Website</label>
      <input id="cl-web" name="website" required inputMode="url" placeholder="clinic.ca" className={input} />
      <div><Button variant="primary" disabled={pending}>{pending ? "Adding…" : "Add client"}</Button></div>
      <Status r={r} />
    </form>
  );
}

export function AttachWorkspace({ agency, options }: { agency: string; options: { id: string; name: string }[] }) {
  const [r, action, pending] = useActionState(A.attachWorkspace.bind(null, agency), null);
  return (
    <form action={action} className="flex flex-col gap-2">
      <label htmlFor="att-ws" className="text-sm font-medium">One of your businesses</label>
      <select id="att-ws" name="workspace" className={input}>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
      <div><Button variant="secondary" disabled={pending}>{pending ? "Adding…" : "Add to this agency"}</Button></div>
      <Status r={r} />
    </form>
  );
}

export function LetGo({ agency, ws, name }: { agency: string; ws: string; name: string }) {
  const [pending, start] = useTransition();
  const [r, setR] = useState<A.Result>(null);
  return (
    <div>
      <Button type="button" variant="quiet" disabled={pending} onClick={() => confirm(`Remove ${name} from this agency? Its data stays with its own owner.`) && start(async () => setR(await A.letGo(agency, ws)))}>Remove</Button>
      {r && !r.ok && <p role="status" className="text-xs text-sg-danger">{r.message}</p>}
    </div>
  );
}

export function WhiteLabelForm({ agency, v }: { agency: string; v: { enabled: boolean; name: string; tag: string; ai: string; app: string; logo_url: string; accent: string; tag_domain: string; verified: boolean } }) {
  const [r, action, pending] = useActionState(A.saveWhiteLabel.bind(null, agency), null);
  const [name, setName] = useState(v.name), [tag, setTag] = useState(v.tag), [logo, setLogo] = useState(v.logo_url), [accent, setAccent] = useState(v.accent);
  const field = (id: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement>, note?: string) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <input id={id} className={input} {...props} />
      {note && <p className="text-xs text-sg-muted">{note}</p>}
    </div>
  );
  return (
    <form action={action} className="grid gap-4 lg:grid-cols-2">
      <div className="flex flex-col gap-3">
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" name="enabled" defaultChecked={v.enabled} className="size-4" />Show my brand to my clients</label>
        {field("wl-name", "Agency name", { name: "name", required: true, maxLength: 60, value: name, onChange: (e) => setName(e.target.value) })}
        {field("wl-tag", "Name for the tag", { name: "tag", maxLength: 60, value: tag, onChange: (e) => setTag(e.target.value), placeholder: `${name || "Agency"} Tag` })}
        {field("wl-ai", "Name for the AI", { name: "ai", maxLength: 60, defaultValue: v.ai, placeholder: `${name || "Agency"} AI` })}
        {field("wl-app", "Name for the app", { name: "app", maxLength: 60, defaultValue: v.app, placeholder: name || "Agency" })}
        {field("wl-logo", "Logo address (https, optional)", { name: "logo_url", type: "url", value: logo, onChange: (e) => setLogo(e.target.value) })}
        {field("wl-accent", "Accent colour (optional)", { name: "accent", maxLength: 7, value: accent, onChange: (e) => setAccent(e.target.value), placeholder: "#1A7F5A" })}
        {field("wl-domain", "Tag domain (optional)", { name: "tag_domain", maxLength: 120, defaultValue: v.tag_domain, placeholder: "tag.youragency.com" },
          v.verified ? "Verified: new tag snippets use this domain." : "Not used yet. Snippets keep using tag.sigmere.com until Sigmere has checked this domain serves the Sigmere tag (a separate step).")}
        <div><Button variant="primary" disabled={pending}>{pending ? "Saving…" : "Save"}</Button></div>
        <Status r={r} />
      </div>
      <div>
        <p className="mb-2 text-sm font-medium">What your clients see</p>
        <div className="rounded-card border border-sg-line bg-sg-surface p-4">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logo.startsWith("https://") ? <img src={logo} alt="" className="h-6 w-auto" /> : <span className="font-display text-lg font-semibold" style={accent.match(/^#[0-9a-fA-F]{6}$/) ? { color: accent } : undefined}>{name || "Agency"}</span>}
          </div>
          <div className="mt-3 rounded-control bg-sg-line-soft px-3 py-2 text-sm">{tag || `${name || "Agency"} Tag`} · live</div>
        </div>
      </div>
    </form>
  );
}
