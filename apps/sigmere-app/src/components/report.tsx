import type { ReactNode } from "react";
import Link from "next/link";
import { Card } from "@hntn/sigmere-ui";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function PageTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="mb-6">
      <h1 className="font-display text-[32px] font-semibold leading-tight sm:text-[40px]">{title}</h1>
      {sub && <p className="mt-1 text-sg-ink-2">{sub}</p>}
    </div>
  );
}

/** Change vs the previous period, as words + arrow. Colour only for money leaking (amber), never alone. */
export function Delta({ value, goodWhenUp = true }: { value: number | null; goodWhenUp?: boolean }) {
  if (value == null) return null;
  const up = value > 0;
  const bad = value !== 0 && up !== goodWhenUp;
  const pct = Math.round(Math.abs(value) * 100);
  return (
    <span className={cx("text-xs", bad ? "text-sg-leak-text" : "text-sg-ink-2")}>
      {value === 0 ? "No change" : `${up ? "▲" : "▼"} ${pct}% vs previous period`}
    </span>
  );
}

/** A KPI tile: number, where it came from, benchmark, change. `text` is already formatted ("—" when missing). */
export function Tile({ label, text, note, benchmark, delta, goodWhenUp, size = "md" }: { label: string; text: string; note: string; benchmark?: string | null; delta?: number | null; goodWhenUp?: boolean; size?: "hero" | "md" }) {
  return (
    <div className={cx("rounded-card border border-sg-line bg-sg-surface p-5", size === "hero" && "p-6")}>
      <div className="text-sm text-sg-muted">{label}</div>
      <div className={cx("mt-1 font-display font-semibold tracking-tight", size === "hero" ? "text-[56px] leading-none" : "text-[32px] leading-tight")}>{text}</div>
      <div className="mt-1 text-xs text-sg-muted">{note}</div>
      {benchmark && <div className="mt-2 text-xs text-sg-ink-2">{benchmark}</div>}
      {delta !== undefined && <div className="mt-1"><Delta value={delta ?? null} goodWhenUp={goodWhenUp} /></div>}
    </div>
  );
}

/** Horizontal bars with the numbers written out (the text is the accessible equivalent). */
export function Bars({ rows, unit = "", highlight }: { rows: { label: string; n: number; sub?: string }[]; unit?: string; highlight?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate text-sg-ink-2" title={r.label}>{r.label}</span>
          <span aria-hidden className="h-2 rounded-full bg-sg-line-soft">
            <span className={cx("block h-2 rounded-full", r.label === highlight ? "bg-sg-leak" : "bg-sg-signal")} style={{ width: `${Math.max(2, (r.n / max) * 100)}%` }} />
          </span>
          <span className="font-mono tabular-nums">{r.n.toLocaleString("en-CA")}{unit}{r.sub ? <span className="ml-1 text-sg-muted">{r.sub}</span> : null}</span>
        </li>
      ))}
    </ul>
  );
}

/** Empty state: what's missing and what to do. */
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: { href: string; label: string } }) {
  return (
    <div className="rounded-control border border-dashed border-sg-line p-5">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1 text-sm text-sg-ink-2">{children}</div>}
      {action && <Link href={action.href} className="mt-3 inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">{action.label}</Link>}
    </div>
  );
}

/** Locked state: honest about what unlocks it, no sample numbers. */
export function Locked({ title, unlock, className }: { title: string; unlock: string; className?: string }) {
  return (
    <Card title={title} className={className}>
      <p className="font-display text-2xl font-semibold text-sg-muted">—</p>
      <p className="mt-1 text-sm text-sg-ink-2">{unlock}</p>
    </Card>
  );
}

/** Simple table wrapper: scrolls sideways on phones instead of squashing. */
export function Table({ head, children, caption }: { head: string[]; children: ReactNode; caption?: string }) {
  return (
    <div className="-mx-5 overflow-x-auto px-5">
      <table className="w-full min-w-[560px] border-collapse text-sm">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b border-sg-line text-left text-xs text-sg-muted">
            {head.map((h, i) => <th key={h} scope="col" className={cx("py-2 pr-3 font-medium", i > 0 && "text-right")}>{h}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function Td({ children, first, className }: { children: ReactNode; first?: boolean; className?: string }) {
  return <td className={cx("border-b border-sg-line-soft py-2 pr-3", first ? "text-left" : "text-right font-mono tabular-nums", className)}>{children}</td>;
}

export const SEVERITY_LABEL: Record<string, string> = { critical: "Urgent", high: "Important", medium: "Worth fixing", low: "Minor" };
