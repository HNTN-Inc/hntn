"use client";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en-CA">
      <body style={{ fontFamily: "Inter, system-ui, sans-serif", padding: 32 }}>
        <h1>Something went wrong on our side.</h1>
        <p>We logged it. Your data is safe.</p>
        <button onClick={reset} style={{ minHeight: 44, padding: "0 16px" }}>Try again</button>
      </body>
    </html>
  );
}
