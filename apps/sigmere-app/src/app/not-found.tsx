export default function NotFound() {
  return (
    <main className="mx-auto max-w-lg p-8">
      <h1 className="text-2xl font-semibold">We can’t find that page</h1>
      <p className="mt-2 text-sg-ink-2">It may have moved, or you may not have access to this site.</p>
      <a className="mt-6 inline-flex min-h-11 items-center text-sg-signal underline" href="/">Go to your sites</a>
    </main>
  );
}
