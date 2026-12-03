"use client";
import { useState, useTransition } from "react";
import { Button } from "@hntn/sigmere-ui";
import { setOutcome, setSpam, type Outcome } from "./actions";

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
