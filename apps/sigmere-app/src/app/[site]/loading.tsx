/** Loading state for every site page: quiet placeholders, no numbers. */
export default function Loading() {
  return (
    <div aria-busy="true" aria-live="polite" className="animate-pulse">
      <span className="sr-only">Loading…</span>
      <div className="mb-6 h-10 w-48 rounded-control bg-sg-line-soft" />
      <div className="grid gap-4 lg:grid-cols-2">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-40 rounded-card border border-sg-line bg-sg-surface" />)}
      </div>
    </div>
  );
}
