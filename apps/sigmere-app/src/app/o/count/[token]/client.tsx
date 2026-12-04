"use client";
import { useActionState, useState } from "react";
import { Button } from "@hntn/sigmere-ui";
import { answerCount } from "./actions";

export function CountForm({ token, counted, preset }: { token: string; counted: number; preset?: string }) {
  const [state, action, pending] = useActionState(answerCount.bind(null, token), null);
  const [mode, setMode] = useState(preset === "more" || preset === "fewer" ? preset : preset === "right" ? "right" : "");
  if (state?.ok) return <p role="status" className="text-lg">{state.message}</p>;
  return (
    <form action={action} className="flex flex-col gap-3">
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">Was the count right?</legend>
        {[["right", "Yes, that's right"], ["more", "I got more"], ["fewer", "I got fewer"]].map(([v, l]) => (
          <label key={v} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-button border px-4 ${mode === v ? "border-sg-signal bg-sg-signal-tint" : "border-sg-line"}`}>
            <input type="radio" name="mode" value={v} checked={mode === v} onChange={() => setMode(v!)} />
            <span className="font-medium">{l}</span>
          </label>
        ))}
      </fieldset>
      {mode === "right" ? (
        <input type="hidden" name="n" value={counted} />
      ) : mode ? (
        <label className="flex flex-col gap-1 text-sm font-medium">
          How many leads came from your website that week?
          <input name="n" inputMode="numeric" required pattern="\d{1,4}" className="min-h-11 rounded-control border border-sg-line bg-sg-surface px-3 text-base" />
        </label>
      ) : null}
      <Button variant="primary" type="submit" disabled={!mode || pending}>{pending ? "Saving…" : "Save"}</Button>
      <p role="status" className="min-h-5 text-sm text-sg-danger">{state && !state.ok ? state.message : ""}</p>
    </form>
  );
}
