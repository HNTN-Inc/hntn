"use client";
import { Button, Card } from "@hntn/sigmere-ui";

/** Error state for every site page: says what happened, offers a retry, never shows stale or made-up numbers. */
export default function SiteError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <Card className="max-w-xl">
      <p className="font-medium">This page couldn’t load its numbers.</p>
      <p className="mt-1 text-sm text-sg-ink-2">Nothing is lost: your tag keeps recording. Try again, and if it keeps happening we’ve already logged it.</p>
      <Button className="mt-4" onClick={reset}>Try again</Button>
    </Card>
  );
}
