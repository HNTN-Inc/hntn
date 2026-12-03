"use client";
import { Button } from "@hntn/sigmere-ui";

export default function Error({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto max-w-lg p-8">
      <h1 className="text-2xl font-semibold">This page didn’t load.</h1>
      <p className="mt-2 text-sg-ink-2">We logged the error. Nothing on your site or ad accounts was changed.</p>
      <Button variant="primary" className="mt-6" onClick={reset}>Try again</Button>
    </main>
  );
}
