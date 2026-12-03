"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { readSite, saveFact, type EditableField } from "./actions";

/** Re-renders the page every few seconds (waiting for the tag). */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}

/** Starts the business read in the background the first time this site is seen. */
export function ReadOnMount({ siteId, needed }: { siteId: string; needed: boolean }) {
  const started = useRef(false);
  const router = useRouter();
  useEffect(() => {
    if (!needed || started.current) return;
    started.current = true;
    readSite(siteId).then(() => router.refresh());
  }, [needed, siteId, router]);
  return null;
}

export function ReadAgain({ siteId, reading }: { siteId: string; reading?: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const router = useRouter();
  const busy = pending || !!reading;
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          start(async () => {
            setMsg(null);
            const r = await readSite(siteId);
            setMsg(r.ok ? `Read ${r.pages} page${r.pages === 1 ? "" : "s"}.` : "We couldn’t read your site just now. Try again in a minute.");
            router.refresh();
          })
        }
        className="min-h-11 text-sm text-sg-ink-2 underline underline-offset-4 disabled:no-underline disabled:opacity-60"
      >
        {busy ? "Reading your site…" : "Read my site again"}
      </button>
      <span role="status" className="text-sm text-sg-muted">{msg}</span>
    </span>
  );
}

export function FactRow({
  siteId, field, label, value, source, options, placeholder, editable = true,
}: {
  siteId: string;
  field: EditableField | null;
  label: string;
  value: string | null;
  source: string;
  options?: { value: string; label: string }[];
  placeholder?: string;
  editable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const id = `fact-${field ?? label}`.replace(/\W+/g, "-");
  const save = () =>
    start(async () => {
      if (!field) return;
      const r = await saveFact(siteId, field, draft);
      if (r.error) setError(r.error);
      else {
        setOpen(false);
        setError(null);
        router.refresh();
      }
    });

  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-1 border-b border-sg-line-soft py-3.5 last:border-b-0 sm:grid-cols-[150px_minmax(0,1fr)_auto] sm:items-baseline">
      <span className="text-sm text-sg-muted">{label}</span>
      {open ? (
        <div className="flex flex-col gap-2">
          <label htmlFor={id} className="sr-only">{label}</label>
          {options ? (
            <select id={id} value={draft} onChange={(e) => setDraft(e.target.value)} className="min-h-11 rounded-control border border-sg-line bg-sg-surface px-3">
              <option value="">Choose…</option>
              {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          ) : (
            <input id={id} value={draft} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} className="min-h-11 rounded-control border border-sg-line bg-sg-surface px-3" autoFocus />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={save} disabled={pending} className="min-h-11 rounded-button border border-sg-ink px-4 text-sm font-medium">{pending ? "Saving…" : "Save"}</button>
            <button type="button" onClick={() => { setOpen(false); setError(null); setDraft(value ?? ""); }} className="min-h-11 px-3 text-sm text-sg-ink-2">Cancel</button>
          </div>
          {error && <p role="alert" className="text-sm text-sg-danger">{error}</p>}
        </div>
      ) : (
        <span className="leading-snug">
          <span className="font-medium">{value ?? "—"}</span>
          <br />
          <span className="text-[13px] text-sg-muted">{source}</span>
        </span>
      )}
      {editable && field && !open ? (
        <button type="button" onClick={() => setOpen(true)} className="min-h-11 justify-self-start whitespace-nowrap text-[13px] text-sg-signal-deep underline-offset-4 hover:underline sm:justify-self-end">
          {value ? "Not right?" : "Add"}
        </button>
      ) : (
        <span />
      )}
    </div>
  );
}
