"use client";
import { useActionState } from "react";
import { Button } from "@hntn/sigmere-ui";
import { createSite } from "./actions";

export function StartForm() {
  const [state, action, pending] = useActionState(createSite, {});
  return (
    <form action={action} className="mt-8 flex flex-col gap-3">
      <label htmlFor="website" className="text-sm font-medium">Your website</label>
      <input
        id="website"
        name="website"
        inputMode="url"
        autoComplete="url"
        placeholder="yourbusiness.ca"
        required
        className="min-h-11 rounded-control border border-sg-line bg-sg-surface px-3 text-base"
      />
      <Button type="submit" variant="primary" disabled={pending}>{pending ? "Setting up…" : "Continue"}</Button>
      {state?.error && <p role="alert" className="text-sm text-sg-danger">{state.error}</p>}
    </form>
  );
}
