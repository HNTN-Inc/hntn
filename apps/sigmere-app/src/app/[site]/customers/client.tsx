"use client";
import { useState, useTransition } from "react";
import { Button } from "@hntn/sigmere-ui";
import { addOfflineCustomer, setOutcome, setSpam, type Outcome } from "./actions";

const OUTCOMES: { key: Outcome; label: string }[] = [
  { key: "booked", label: "Booked" },
  { key: "showed", label: "Showed" },
  { key: "won", label: "Won $" },
  { key: "lost", label: "Not a fit" },
];

export function OutcomeButtons({ siteId, leadId, status, valueCents }: { siteId: string; leadId: string; status: string; valueCents: number | null }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [current, setCurrent] = useState(status);
  const [asking, setAsking] = useState(false);
  const [dollars, setDollars] = useState(valueCents ? String(valueCents / 100) : "");

  const save = (o: Outcome, d?: string) =>
    start(async () => {
      const r = await setOutcome(siteId, leadId, o, d);
      if (r.ok) {
        setCurrent(o);
        setAsking(false);
        setMsg("Saved");
      } else setMsg(r.error ?? "Couldn't save");
    });

  return (
    <div>
      <div role="group" aria-label="What happened with this lead" className="flex flex-wrap gap-2">
        {OUTCOMES.map((o) => (
          <Button
            key={o.key}
            aria-pressed={current === o.key}
            disabled={pending}
            className={current === o.key ? "border-sg-signal bg-sg-signal-tint text-sg-signal-deep" : ""}
            onClick={() => (o.key === "won" ? setAsking(true) : save(o.key))}
          >
            {o.label}
          </Button>
        ))}
        {current !== "new" && <Button variant="quiet" disabled={pending} onClick={() => save("new")}>Clear</Button>}
      </div>
      {asking && (
        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); save("won", dollars); }}>
          <label className="flex flex-col text-sm">
            <span className="text-sg-ink-2">How much was the job? (optional)</span>
            <input inputMode="decimal" value={dollars} onChange={(e) => setDollars(e.target.value)} placeholder="Dollars, like 450" className="min-h-11 rounded-control border border-sg-line px-3" />
          </label>
          <Button type="submit" variant="primary" disabled={pending}>Save as won</Button>
        </form>
      )}
      <p role="status" className="mt-2 min-h-5 text-sm text-sg-muted">{pending ? "Saving…" : msg}</p>
    </div>
  );
}

export function SpamToggle({ siteId, leadId, spam }: { siteId: string; leadId: string; spam: boolean }) {
  const [pending, start] = useTransition();
  const [on, setOn] = useState(spam);
  return (
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="size-5 accent-sg-signal"
        checked={on}
        disabled={pending}
        onChange={(e) => {
          const v = e.target.checked;
          start(async () => {
            const r = await setSpam(siteId, leadId, v);
            if (r.ok) setOn(v);
          });
        }}
      />
      Marked as spam {on && <span className="text-sg-muted">(left out of every number)</span>}
    </label>
  );
}

const SOURCES = [
  { key: "walk_in", label: "Walk-in" },
  { key: "referral", label: "Referral (word of mouth)" },
  { key: "repeat", label: "Returning customer" },
  { key: "phone", label: "Phone call we didn't see" },
  { key: "other", label: "Other" },
];

/** "Add an offline customer": a small form in a disclosure. Name is optional; nothing else about the person is kept. */
export function AddOfflineCustomer({ siteId, currency }: { siteId: string; currency: string }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ source: "walk_in", name: "", date: today, status: "booked", dollars: "", postal: "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const input = "min-h-11 rounded-control border border-sg-line bg-sg-surface px-3";
  return (
    <div className="relative">
      <Button variant="primary" aria-expanded={open} aria-controls="offline-form" onClick={() => { setOpen(!open); setMsg(null); }}>
        Add an offline customer
      </Button>
      {open && (
        <form
          id="offline-form"
          className="absolute right-0 z-20 mt-2 flex w-[min(92vw,360px)] flex-col gap-3 rounded-card border border-sg-line bg-sg-surface p-4 shadow-lg"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await addOfflineCustomer(siteId, f);
              if (r.ok) {
                setMsg("Added. Their journey is in the list.");
                setF({ ...f, name: "", dollars: "", postal: "" });
              } else setMsg(r.error ?? "Couldn't save");
            });
          }}
        >
          <p className="text-sm text-sg-ink-2">For customers who didn&apos;t come through your website, so your totals are complete.</p>
          <label className="flex flex-col gap-1 text-sm">Where they came from
            <select className={input} value={f.source} onChange={set("source")}>{SOURCES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
          </label>
          <label className="flex flex-col gap-1 text-sm">Date
            <input type="date" required className={input} value={f.date} max={today} onChange={set("date")} />
          </label>
          <label className="flex flex-col gap-1 text-sm">What happened
            <select className={input} value={f.status} onChange={set("status")}>
              <option value="booked">Booked</option><option value="showed">Showed up</option><option value="won">Paid</option><option value="new">Not booked yet</option>
            </select>
          </label>
          {f.status === "won" && (
            <label className="flex flex-col gap-1 text-sm">How much they paid ({currency}, optional)
              <input inputMode="decimal" className={input} value={f.dollars} onChange={set("dollars")} placeholder="Like 450" />
            </label>
          )}
          <label className="flex flex-col gap-1 text-sm">Name (optional)
            <input className={input} value={f.name} maxLength={80} onChange={set("name")} autoComplete="off" />
          </label>
          <label className="flex flex-col gap-1 text-sm">Postal code (optional, for the Area map)
            <input className={input} value={f.postal} maxLength={10} onChange={set("postal")} autoComplete="off" />
          </label>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" disabled={pending}>{pending ? "Saving…" : "Add customer"}</Button>
            <Button type="button" variant="quiet" onClick={() => setOpen(false)}>Close</Button>
          </div>
          <p role="status" className="min-h-5 text-sm text-sg-muted">{msg}</p>
        </form>
      )}
    </div>
  );
}
