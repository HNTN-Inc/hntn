import type { ReactNode } from "react";
import type { Chip } from "@hntn/sigmere";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
type LinkComp = (p: { href: string; className?: string; children: ReactNode; "aria-current"?: "step" | "true"; "aria-label"?: string }) => ReactNode;
const A: LinkComp = ({ children, ...p }) => <a {...p}>{children}</a>;

const TONE: Record<Chip["tone"], string> = {
  page: "bg-sg-line-soft text-sg-ink-2",
  left: "bg-sg-leak-tint text-sg-leak-text",
  ok: "bg-sg-signal-tint text-sg-signal-deep",
};

/** A journey in one line: grey = where they came from / pages, amber = where they left, green = outcomes. */
export function PathChips({ chips, label = "Journey" }: { chips: Chip[]; label?: string }) {
  if (!chips.length) return <span className="text-sg-muted">—</span>;
  return (
    <ol aria-label={label} className="m-0 flex list-none flex-wrap items-center gap-1 p-0">
      {chips.map((c, i) => (
        <li key={i} className="flex items-center gap-1">
          {i > 0 && <span aria-hidden className="text-xs text-sg-muted">›</span>}
          <span className={cx("whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", TONE[c.tone])}>
            {c.tone === "left" && <span className="sr-only">Left: </span>}
            {c.t}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** The plain-words story of one journey. Numbers are filled in by the engine, never written by a model. */
export function StoryLine({ children, source }: { children: ReactNode; source?: string }) {
  return (
    <section className="rounded-card border border-sg-line bg-sg-surface px-5 py-4">
      <p className="m-0 text-lg leading-relaxed">{children}</p>
      {source && <p className="mt-2 text-xs text-sg-muted">{source}</p>}
    </section>
  );
}

export interface TimelineStep {
  key: string;
  when: string;
  /** "2 days later" between this step and the one before */
  gap?: string;
  title: string;
  flag?: string;
  chips: Chip[];
  leak?: boolean;
  outcome?: boolean;
  href?: string;
}

/**
 * Her Journey Map: one step per visit, then the outcome. Dashed gaps say how long between visits.
 * Steps are links (selection lives in the URL). Leak steps have an amber outline. Stacks on phones.
 */
export function JourneyTimeline({ steps, selected, link: L = A }: { steps: TimelineStep[]; selected: number | null; link?: LinkComp }) {
  return (
    <ol className="m-0 flex list-none flex-col gap-2 p-0 md:flex-row md:items-stretch md:gap-0">
      {steps.map((s, i) => {
        const sel = selected === i;
        const body = (
          <>
            <span className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-sg-muted">
              <span>{s.when}</span>
              {s.flag && <span className={cx("font-semibold", s.leak ? "text-sg-leak-text" : "text-sg-signal-deep")}>{s.flag}</span>}
            </span>
            <span className="mt-1 block font-semibold text-sg-ink">{s.title}</span>
            <span className="mt-2 block"><PathChips chips={s.chips} label={`${s.title}: what happened`} /></span>
          </>
        );
        const box = cx(
          "block h-full rounded-control border p-3 text-left",
          s.leak ? "border-sg-leak" : s.outcome ? "border-sg-signal" : "border-sg-line",
          sel ? "ring-2 ring-sg-ink ring-offset-1" : "",
          s.href ? "hover:bg-sg-paper focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sg-signal" : "",
        );
        return (
          <li key={s.key} className="flex flex-col md:min-w-0 md:flex-1 md:flex-row">
            {i > 0 && (
              <span className="flex items-center gap-2 py-1 pl-4 text-xs text-sg-muted md:w-20 md:shrink-0 md:flex-col md:justify-center md:px-1 md:py-0 md:pl-1">
                <span aria-hidden className="h-4 border-l border-dashed border-sg-line-strong md:h-0 md:w-full md:border-l-0 md:border-t" />
                <span className="md:text-center">{s.gap || ""}</span>
              </span>
            )}
            <div className="min-w-0 flex-1">
              {s.href ? (
                <L href={s.href} className={box} aria-current={sel ? "step" : undefined}>{body}</L>
              ) : (
                <div className={box}>{body}</div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Page-by-page time bars for one visit. Widths are relative to the longest page in the visit. */
export function PageBars({ rows }: { rows: { page: string; time: string; ms: number | null; did: string; end?: string; leak?: boolean }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.ms ?? 0));
  return (
    <ol className="m-0 flex list-none flex-col gap-3 p-0">
      {rows.map((r, i) => (
        <li key={i}>
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <span className="font-medium">{r.page}</span>
            <span className="font-mono text-xs text-sg-muted">{r.time}</span>
          </div>
          <div aria-hidden className="mt-1 h-2 rounded-full bg-sg-line-soft">
            <div className={cx("h-2 rounded-full", r.leak ? "bg-sg-leak" : "bg-sg-signal")} style={{ width: `${Math.max(3, Math.round(((r.ms ?? 0) / max) * 100))}%` }} />
          </div>
          <p className="mt-1 text-sm text-sg-ink-2">
            {r.did}
            {r.end && <span className={cx("ml-2 text-xs font-semibold", r.leak ? "text-sg-leak-text" : "text-sg-signal-deep")}>{r.end}</span>}
          </p>
        </li>
      ))}
    </ol>
  );
}
