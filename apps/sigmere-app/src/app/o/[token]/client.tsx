"use client";
import { useActionState, useState } from "react";
import { Button } from "@hntn/sigmere-ui";
import { answer } from "./actions";

export function AnswerForm({ token, preset }: { token: string; preset?: string }) {
  const [state, action, pending] = useActionState(answer.bind(null, token), null);
  const [pick, setPick] = useState(preset === "booked" || preset === "won" || preset === "not_a_fit" ? preset : "");
  if (state?.ok) return <p role="status" className="text-lg">{state.message}</p>;
  return (
    <form action={action} className="flex flex-col gap-3">
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">Outcome</legend>
        {[["booked", "1 · Booked"], ["won", "2 · Won ($)"], ["not_a_fit", "3 · Not a fit"]].map(([v, l]) => (
          <label key={v} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-button border px-4 ${pick === v ? "border-sg-signal bg-sg-signal-tint" : "border-sg-line"}`}>
            <input type="radio" name="a" value={v} checked={pick === v} onChange={() => setPick(v!)} />
            <span className="font-medium">{l}</span>
          </label>
        ))}
      </fieldset>
      {pick === "won" && (
        <label className="flex flex-col gap-1 text-sm font-medium">
          Amount (optional)
          <input name="amount" inputMode="decimal" placeholder="450" className="min-h-11 rounded-control border border-sg-line bg-sg-surface px-3 text-base" />
        </label>
      )}
      <Button variant="primary" type="submit" disabled={!pick || pending}>{pending ? "Saving…" : "Save"}</Button>
      <p role="status" className="min-h-5 text-sm text-sg-danger">{state && !state.ok ? state.message : ""}</p>
    </form>
  );
}
