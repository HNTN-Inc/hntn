"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export function CopySnippet({ snippet }: { snippet: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-stretch gap-2">
      <code className="min-w-0 flex-1 break-all rounded-control border border-sg-line bg-sg-line-soft px-3 py-2 font-mono text-sm">{snippet}</code>
      <button
        type="button"
        className="min-h-11 rounded-control bg-sg-ink px-4 text-sm font-medium text-white"
        onClick={() => navigator.clipboard.writeText(snippet).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); })}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

/** Re-renders the page while we wait for the first event. */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
