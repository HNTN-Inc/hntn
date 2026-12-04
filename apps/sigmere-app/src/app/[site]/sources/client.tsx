"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "@hntn/sigmere-ui";
import { draftAreaShift } from "./actions";

/** Drafts the location change as a recommendation in the Fix list. Never edits targeting. */
export function DraftShiftButton({ siteId, query, code, primary = false, label }: { siteId: string; query: string; code?: string; primary?: boolean; label: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        variant={primary ? "primary" : "secondary"}
        disabled={pending}
        onClick={() => start(async () => {
          const r = await draftAreaShift(siteId, query, code);
          setMsg(r.ok ? { ok: true, text: `Drafted ${r.n} change${r.n === 1 ? "" : "s"} for your approval.` } : { ok: false, text: r.error ?? "Couldn't draft it." });
        })}
      >
        {pending ? "Drafting…" : label}
      </Button>
      <p role="status" className="min-h-5 text-sm text-sg-ink-2">
        {msg?.text}{" "}
        {msg?.ok && <Link className="font-medium text-sg-signal-deep underline underline-offset-4" href={`/${siteId}/fix-list?tab=todo`}>Review in Fix list</Link>}
      </p>
    </div>
  );
}
