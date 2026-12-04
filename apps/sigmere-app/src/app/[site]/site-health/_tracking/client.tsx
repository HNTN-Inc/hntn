"use client";
import { useState, useTransition } from "react";
import { Button } from "@hntn/sigmere-ui";
import { runTrackingCheck, sendTestLead } from "./actions";

export function TrackingActions({ siteId, hasCheck }: { siteId: string; hasCheck: boolean }) {
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<"check" | "lead" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const go = (which: "check" | "lead") =>
    start(async () => {
      setBusy(which);
      setMsg(null);
      const r = which === "check" ? await runTrackingCheck(siteId) : await sendTestLead(siteId);
      setMsg({ ok: r.ok, text: r.message });
      setBusy(null);
    });
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <Button variant={hasCheck ? "secondary" : "primary"} disabled={pending} onClick={() => go("check")}>
          {busy === "check" ? "Reading your site…" : "Run check"}
        </Button>
        <Button variant={hasCheck ? "primary" : "secondary"} disabled={pending} onClick={() => go("lead")}>
          {busy === "lead" ? "Sending test lead…" : "Send test lead"}
        </Button>
      </div>
      <p role="status" className={`mt-2 min-h-5 text-sm ${msg && !msg.ok ? "text-sg-danger" : "text-sg-ink-2"}`}>{msg?.text}</p>
    </div>
  );
}
