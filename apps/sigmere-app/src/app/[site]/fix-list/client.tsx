"use client";
import { useState, useTransition } from "react";
import { Button } from "@hntn/sigmere-ui";
import { decideRecommendation, type Decision } from "./actions";

const DONE: Record<Decision, string> = {
  approve: "Approved. It's logged in History; nothing changed in your ad account.",
  skip: "Skipped. It won't come back unless the numbers change.",
  snooze: "Snoozed for 30 days.",
  reopen: "Back in your to-do list.",
};

/** Approve / Skip / Snooze for an open recommendation; Undo for a decided one. One green button. */
export function RecDecision({ siteId, id, status }: { siteId: string; id: string; status: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const go = (d: Decision) => start(async () => {
    const r = await decideRecommendation(siteId, id, d);
    setMsg(r.ok ? DONE[d] : r.error ?? "Couldn't save.");
  });
  const open = status === "open" || status === "snoozed";
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {open ? (
          <>
            <Button variant="primary" disabled={pending} onClick={() => go("approve")}>{pending ? "Saving…" : "Approve"}</Button>
            <Button variant="secondary" disabled={pending} onClick={() => go("snooze")}>Snooze 30 days</Button>
            <Button variant="secondary" disabled={pending} onClick={() => go("skip")}>Skip</Button>
          </>
        ) : status !== "applied" ? (
          <Button variant="secondary" disabled={pending} onClick={() => go("reopen")}>{pending ? "Saving…" : "Undo"}</Button>
        ) : null}
      </div>
      <p role="status" className="min-h-5 text-sm text-sg-ink-2">{msg}</p>
    </div>
  );
}
