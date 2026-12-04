"use client";
import { useState, useTransition } from "react";
import { Button } from "@hntn/sigmere-ui";
import { applyInGoogleAds, checkInGoogleAds, decideRecommendation, undoInGoogleAds, type Decision } from "./actions";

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

/**
 * Apply an approved area change in Google Ads: 1) Google checks it (changes nothing), 2) the admin ticks
 * a box and applies exactly that, 3) Undo puts it back. Every step is a click; nothing runs on its own.
 */
export function ApplyInGoogleAds({ siteId, id, status, check, applied, canApply }: {
  siteId: string; id: string; status: string; canApply: boolean;
  check: { at: string; hash: string; ops: { kind: string; label: string }[]; skipped: { code: string; campaignName: string | null; why: string }[]; error?: string } | null;
  applied: { at: string; ops: { label: string }[] } | null;
}) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const fresh = !!check && !check.error && Date.now() - new Date(check.at).getTime() < 30 * 60_000;
  const run = (f: () => Promise<{ ok: boolean; error?: string }>, okText: string) => start(async () => {
    const r = await f();
    setMsg(r.ok ? okText : r.error ?? "Google Ads said no.");
    setSure(false);
  });

  if (!canApply) return <p className="text-sm text-sg-ink-2">Only the workspace owner or an admin can apply changes in Google Ads, and Google Ads must be connected.</p>;

  if (status === "applied" && applied) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm">Applied in Google Ads on {new Date(applied.at).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" })}:</p>
        <ul className="list-disc pl-5 text-sm text-sg-ink-2">{applied.ops.map((o) => <li key={o.label}>{o.label}</li>)}</ul>
        <div><Button variant="secondary" disabled={pending} onClick={() => run(() => undoInGoogleAds(siteId, id), "Undone in Google Ads. It's logged in History.")}>{pending ? "Undoing…" : "Undo in Google Ads"}</Button></div>
        <p role="status" className="min-h-5 text-sm text-sg-ink-2">{msg}</p>
      </div>
    );
  }
  if (status !== "approved") return null;

  return (
    <div className="flex flex-col gap-3">
      {!check && <p className="text-sm text-sg-ink-2">First, Google checks the exact changes. This changes nothing in your account.</p>}
      {check && (
        <div className="flex flex-col gap-2">
          {check.error ? (
            <p className="rounded-control bg-sg-leak-tint px-3 py-2 text-sm text-sg-leak-text">Google rejected the check: {check.error}</p>
          ) : check.ops.length ? (
            <>
              <p className="text-sm font-medium">Google accepted {check.ops.length} change{check.ops.length === 1 ? "" : "s"}:</p>
              <ul className="list-disc pl-5 text-sm">{check.ops.map((o) => <li key={o.label}>{o.label}</li>)}</ul>
            </>
          ) : <p className="text-sm">Nothing Sigmere can change automatically.</p>}
          {check.skipped.length > 0 && (
            <details className="text-sm text-sg-ink-2">
              <summary className="cursor-pointer">Left as is ({check.skipped.length})</summary>
              <ul className="mt-1 list-disc pl-5">{check.skipped.map((s, i) => <li key={i}><span className="font-mono">{s.code}</span>{s.campaignName ? ` in “${s.campaignName}”` : ""}: {s.why}</li>)}</ul>
            </details>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={fresh && check!.ops.length ? "secondary" : "primary"} disabled={pending} onClick={() => run(() => checkInGoogleAds(siteId, id), "Checked with Google. Nothing changed yet.")}>
          {pending ? "Working…" : check ? "Check again" : "Check with Google"}
        </Button>
      </div>
      {fresh && check!.ops.length > 0 && (
        <div className="flex flex-col gap-2 rounded-control border border-sg-line p-3">
          <label className="flex min-h-11 items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1 size-4" checked={sure} onChange={(e) => setSure(e.target.checked)} />
            <span>I want to change my live Google Ads account now. I can undo it here.</span>
          </label>
          <div><Button variant="primary" disabled={!sure || pending} onClick={() => run(() => applyInGoogleAds(siteId, id, check!.hash), "Applied in Google Ads. It's logged in History, with undo.")}>
            {pending ? "Applying…" : `Apply ${check!.ops.length} change${check!.ops.length === 1 ? "" : "s"} in Google Ads`}
          </Button></div>
        </div>
      )}
      <p role="status" className="min-h-5 text-sm text-sg-ink-2">{msg}</p>
    </div>
  );
}
