import type { ButtonHTMLAttributes, ReactNode } from "react";
import { display, type Num } from "./format";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/** Rule: one `primary` (signal-green) button per screen. Everything else is `secondary` or `quiet`. */
export function Button({
  variant = "secondary",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "quiet" }) {
  return (
    <button
      {...props}
      className={cx(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-button px-4 text-base font-medium transition-colors",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sg-signal",
        "disabled:cursor-not-allowed disabled:opacity-50",
        variant === "primary" && "bg-sg-signal text-white hover:bg-sg-signal-deep",
        variant === "secondary" && "border border-sg-line bg-sg-surface text-sg-ink hover:border-sg-ink-2",
        variant === "quiet" && "text-sg-ink-2 underline-offset-4 hover:underline",
        className,
      )}
    />
  );
}

export function Card({ children, className, title, source }: { children: ReactNode; className?: string; title?: string; source?: string }) {
  return (
    <section className={cx("rounded-card border border-sg-line bg-sg-surface p-5", className)}>
      {title && (
        <header className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="text-base font-semibold text-sg-ink">{title}</h2>
          {source && <span className="text-xs text-sg-muted">{source}</span>}
        </header>
      )}
      {children}
    </section>
  );
}

/** Only rendered in demo mode. */
export function ExamplePill() {
  return (
    <span className="inline-flex items-center rounded-full bg-sg-leak-tint px-3 py-1 text-xs font-medium text-sg-leak-text">
      Example data
    </span>
  );
}

export function StatusDot({ tone, label }: { tone: "ok" | "warn" | "bad" | "off"; label: string }) {
  const color = { ok: "bg-sg-signal", warn: "bg-sg-leak", bad: "bg-sg-danger", off: "bg-sg-line" }[tone];
  return (
    <span className="inline-flex items-center gap-2 text-sm text-sg-ink-2">
      <span aria-hidden className={cx("size-2 rounded-full", color)} />
      {label}
    </span>
  );
}

/** A big number with its source always visible. Handles "—" and "~ est." */
export function Metric({ label, num, fmt, size = "xl", benchmark }: { label: string; num: Num; fmt?: (v: number) => string; size?: "hero" | "xl" | "md"; benchmark?: string }) {
  const d = display(num, fmt);
  return (
    <div>
      <div className="text-sm text-sg-muted">{label}</div>
      <div
        className={cx(
          "font-display font-semibold tracking-tight text-sg-ink",
          size === "hero" && "text-[56px] leading-none sm:text-hero",
          size === "xl" && "text-[44px] leading-none",
          size === "md" && "text-2xl",
        )}
      >
        {d.text}
      </div>
      <div className="mt-1 text-xs text-sg-muted">{d.note}</div>
      {benchmark && <div className="mt-1 text-xs text-sg-ink-2">{benchmark}</div>}
    </div>
  );
}

/** Logo from the brand kit files (synced to /brand in each app). Never redrawn. */
export function Logo({ variant = "color", lockup = "horizontal", height = 28 }: { variant?: "color" | "reverse" | "ink" | "white"; lockup?: "horizontal" | "stacked" | "mark"; height?: number }) {
  const file = lockup === "mark" ? `sigmere-mark-${variant}.svg` : `sigmere-logo-${lockup}-${variant}.svg`;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/brand/logo/svg/${file}`} alt="Sigmere" height={height} style={{ height, width: "auto", alignSelf: "flex-start" }} />;
}

export function ByHntn() {
  return <p className="text-sm text-sg-muted">by HNTN · HNTN Inc., Oakville, ON</p>;
}
