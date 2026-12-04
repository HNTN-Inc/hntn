import type { ReactNode } from "react";
import type { Drop, Dropoff } from "@hntn/sigmere";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
type LinkComp = (p: { href: string; className?: string; children: ReactNode; "aria-current"?: "true"; "aria-label"?: string }) => ReactNode;
const A: LinkComp = ({ children, ...p }) => <a {...p}>{children}</a>;
const n = (x: number) => x.toLocaleString("en-CA");
const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);
const H = 230;

/**
 * "Follow the N visitors": stage bars (height ∝ people, top-aligned), a light green band continuing at the next
 * stage's height, and an amber drain falling from the lost part of each bar. Each drain has a drop card (a link,
 * so the selection lives in the URL). Scrolls sideways under 900 px. A hidden table carries the same numbers.
 */
export function FlowMap({ data, selected, hrefFor, money, link: L = A }: {
  data: Dropoff;
  selected: number | null;
  hrefFor: (drop: number) => string;
  money: (cents: number) => string;
  link?: LinkComp;
}) {
  const max = data.stages[0]?.n || 1;
  const h = (v: number) => Math.max(2, Math.round((v / max) * H));
  const cols = data.stages.map(() => "minmax(84px,1fr)").join(" 72px ");
  return (
    <div>
      {/* a table ignores sr-only's 1px width, so the wrapper is the hidden box */}
      <div className="sr-only">
      <table>
        <caption>Visitors at each step</caption>
        <thead><tr><th scope="col">Step</th><th scope="col">People</th><th scope="col">Left after this step</th><th scope="col">Top reason</th></tr></thead>
        <tbody>
          {data.stages.map((s, i) => {
            const d = data.drops[i];
            return (
              <tr key={s.key}><th scope="row">{s.label}</th><td>{n(s.n)}</td><td>{d ? n(d.lost) : "—"}</td><td>{d?.reasons.find((r) => r.key !== "came_back")?.what ?? "—"}</td></tr>
            );
          })}
        </tbody>
      </table>
      </div>
      <div className="overflow-x-auto pb-2">
        <div className="grid min-w-[900px] gap-y-2.5" style={{ gridTemplateColumns: cols }}>
          {data.stages.map((s, i) => (
            <div key={`l-${s.key}`} style={{ gridRow: 1, gridColumn: i * 2 + 1 }} className="pr-2" aria-hidden>
              <div className="text-[13px] text-sg-muted">{s.label}</div>
              <div className={cx("font-display text-[22px] font-semibold", i === data.stages.length - 1 ? "text-sg-signal" : "text-sg-ink")}>{n(s.n)}</div>
            </div>
          ))}
          {data.stages.map((s, i) => (
            <div key={`b-${s.key}`} style={{ gridRow: 2, gridColumn: i * 2 + 1, height: H }} aria-hidden>
              <div className={cx("rounded", i === data.stages.length - 1 ? "bg-sg-signal-deep" : "bg-sg-signal")} style={{ height: h(s.n) }} />
            </div>
          ))}
          {data.drops.map((d, i) => {
            const top = h(data.stages[i]!.n);
            const next = h(data.stages[i + 1]!.n);
            const sel = selected === i;
            return (
              <svg key={`c-${i}`} aria-hidden style={{ gridRow: 2, gridColumn: i * 2 + 2, height: H, width: "100%" }} viewBox={`0 0 72 ${H}`} preserveAspectRatio="none">
                <rect x="0" y="0" width="72" height={next} className="fill-sg-reflection-2" />
                {top > next ? <polygon points={`0,${next} 0,${top} 44,${H} 16,${H}`} className={sel ? "fill-sg-leak" : "fill-sg-leak opacity-40"} /> : null}
              </svg>
            );
          })}
          {data.drops.map((d, i) => {
            const top = d.reasons.find((r) => r.key !== "came_back");
            const sel = selected === i;
            return (
              <div key={`d-${i}`} style={{ gridRow: 3, gridColumn: `${i * 2 + 1} / span 2` }} className="pr-2">
                <L
                  href={hrefFor(i)}
                  aria-current={sel ? "true" : undefined}
                  aria-label={`${n(d.lost)} left ${d.where}. ${top ? `Top reason: ${top.what}.` : ""} ${d.monthlyCents ? `About ${money(d.monthlyCents)} a month.` : ""} Show why`}
                  className={cx(
                    "flex min-h-11 flex-col gap-0.5 rounded-[12px] border px-3 py-2.5 text-left no-underline",
                    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sg-signal",
                    sel ? "border-2 border-sg-leak bg-sg-leak-tint" : "border-sg-line bg-sg-surface hover:border-sg-line-strong",
                  )}
                >
                  <span className="text-[15px] font-semibold text-sg-leak-text">−{n(d.lost)} left</span>
                  <span className="text-[13px] text-sg-ink-2">{!d.enough ? `Under 30 visitors here` : top?.what ?? "No clear reason yet"}</span>
                  {d.monthlyCents ? <span className="font-mono text-[13px] font-medium text-sg-leak-text">~{money(d.monthlyCents)} a month</span> : null}
                  {d.costliest ? <span className="text-xs font-semibold text-sg-signal-deep">{d.monthlyCents ? "Costs you the most" : "Most people lost"}</span> : null}
                </L>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** "Why N people left {where}": reasons with share bars, evidence, signal and one outline action each. */
export function DropReasons({ drop, actionHref, googleAds, link: L = A }: { drop: Drop; actionHref: (key: string) => string; googleAds: boolean; link?: LinkComp }) {
  const p = drop.phone;
  const dsk = drop.desktop;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Why {n(drop.lost)} {drop.lost === 1 ? "person" : "people"} left {drop.where}</h2>
        <span className="text-[13px] text-sg-muted">
          Phones kept going: {pct(p.rate)} · desktop: {pct(dsk.rate)}
        </span>
      </div>
      {!drop.enough ? (
        <p className="text-sm text-sg-ink-2">Only {n(drop.entering)} visitors reached this step. Reasons show once 30 or more have, so a handful of visits can't mislead you.</p>
      ) : drop.reasons.length === 0 ? (
        <p className="text-sm text-sg-ink-2">No clear reason yet. None of the signals we watch (speed, scrolling, taps that don't work, form fields, booking clicks, location) stand out for these visitors.</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {drop.reasons.map((r) => (
            <li key={r.key} className="grid grid-cols-1 items-center gap-x-4 gap-y-2 border-t border-sg-line-soft py-3.5 sm:grid-cols-[minmax(0,1fr)_auto]">
              <div className="flex min-w-0 flex-col gap-1.5">
                <div className="flex flex-wrap items-baseline gap-2.5">
                  <b className="text-[15px]">{r.what}</b>
                  <span className="text-[13px] text-sg-muted">{pct(r.share)} of them</span>
                </div>
                <div role="img" aria-label={`${pct(r.share)} of them`} className="h-1.5 max-w-[420px] overflow-hidden rounded-sm bg-sg-line-soft">
                  <div className={cx("h-full", r.key === "came_back" ? "bg-sg-reflection-1" : "bg-sg-leak")} style={{ width: `${Math.min(100, Math.round(r.share * 100))}%` }} />
                </div>
                <span className="text-sm text-sg-ink-2">{r.evidence}</span>
                <span className="text-xs text-sg-muted">Seen by: {r.signal}</span>
              </div>
              {r.key !== "came_back" ? (
                <L href={actionHref(r.key)} className="justify-self-start whitespace-nowrap rounded-button border border-sg-signal px-3 py-2.5 text-sm font-semibold text-sg-signal no-underline hover:bg-sg-signal-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sg-signal">
                  {r.action}
                </L>
              ) : <span />}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-sg-muted">
        Reasons can overlap. Shown only with 30+ visitors at this step.
        {drop.enough && drop.unexplained > 0 ? ` No clear reason yet for ${n(drop.unexplained)}.` : ""}
        {googleAds ? "" : " Ad-and-page match, wrong searches and the Google location report appear once Google Ads is connected."}
      </p>
    </div>
  );
}

/** Go deeper (Pro): compare, 6-month trend, the dollar math, the local market, ask. Reused for areas. */
export function DeepPanel({ title, compare, trend, notes, math, market, ask, onCloseHref, link: L = A }: {
  title: string;
  compare: { measure: string; you: string; bench: string; source: string; worse: boolean }[];
  trend: { label: string; rate: number | null; entering: number }[];
  notes: { when: string; summary: string }[];
  math: string | null;
  market: { label: string; value: string; source: string }[];
  ask: ReactNode;
  onCloseHref: string;
  link?: LinkComp;
}) {
  const maxR = Math.max(0.01, ...trend.map((t) => t.rate ?? 0));
  return (
    <section aria-label="Deeper look" className="flex flex-col gap-5 rounded-card border border-sg-line bg-sg-surface p-5">
      <div className="flex items-baseline justify-between gap-2">
        <div>
          <span className="text-xs font-semibold text-sg-muted">DEEPER LOOK</span>
          <h2 className="text-lg font-semibold">{title}</h2>
        </div>
        <L href={onCloseHref} className="text-sm text-sg-signal underline">Close</L>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-semibold">How you compare</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-sg-muted"><th className="py-1.5 pr-3 font-medium">Measure</th><th className="py-1.5 pr-3 font-medium">You</th><th className="py-1.5 pr-3 font-medium">Benchmark</th><th className="py-1.5 font-medium">Source</th></tr></thead>
              <tbody>
                {compare.map((c) => (
                  <tr key={c.measure} className="border-t border-sg-line-soft">
                    <td className="py-2 pr-3">{c.measure}</td>
                    <td className={cx("py-2 pr-3 font-mono", c.worse && "font-semibold text-sg-leak-text")}>{c.you}{c.worse ? <span className="sr-only"> (worse than the range)</span> : null}</td>
                    <td className="py-2 pr-3 font-mono">{c.bench}</td>
                    <td className="py-2 text-xs text-sg-muted">{c.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Last 6 months: share who kept going</h3>
          <div className="flex h-28 items-end gap-2" role="img" aria-label={trend.map((t) => `${t.label}: ${pct(t.rate)}`).join(", ")}>
            {trend.map((t, i) => (
              <div key={t.label + i} className="flex flex-1 flex-col items-center gap-1">
                <span className="text-xs text-sg-ink-2">{pct(t.rate)}</span>
                <div className={cx("w-full rounded-t", i === trend.length - 1 ? "bg-sg-leak" : "bg-sg-reflection-1")} style={{ height: `${Math.round(((t.rate ?? 0) / maxR) * 72) + 2}px` }} />
                <span className="text-xs text-sg-muted">{t.label}</span>
              </div>
            ))}
          </div>
          {notes.length ? (
            <ul className="mt-2 list-none p-0 text-xs text-sg-ink-2">{notes.map((x, i) => <li key={i}>{x.when}: {x.summary}</li>)}</ul>
          ) : <p className="mt-2 text-xs text-sg-muted">No changes logged in these months.</p>}
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">How we got the dollar figure</h3>
          <p className="text-sm text-sg-ink-2">{math ?? "No dollar figure yet: it needs a normal rate for this step (3 months of your own history, or a benchmark) and an average customer value."}</p>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Your local market</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            {market.map((m) => (
              <div key={m.label} className="contents">
                <dt className="text-sg-muted">{m.label}</dt>
                <dd className="m-0"><span className="font-mono">{m.value}</span> <span className="text-xs text-sg-muted">{m.source}</span></dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <div>{ask}</div>
      <p className="text-xs text-sg-muted">Benchmarks show a range (the middle half of businesses) and the date. Sigmere network numbers use at least 5 businesses and never show anyone's own data. “—” means we don't have a good number yet.</p>
    </section>
  );
}

/**
 * Overview's small drop-off chart: one bar per stage (height ∝ people), the number lost under each,
 * and an amber outline on the step that costs the most. The list is the accessible equivalent.
 */
export function MiniFlow({ data }: { data: Dropoff }) {
  const max = data.stages[0]?.n || 1;
  const worst = data.costliest !== null ? data.drops[data.costliest]?.from ?? null : null;
  return (
    <ol className="m-0 grid list-none gap-2 p-0" style={{ gridTemplateColumns: `repeat(${data.stages.length}, minmax(0, 1fr))` }}>
      {data.stages.map((s, i) => (
        <li key={s.key} className="flex min-w-0 flex-col items-stretch gap-1 text-center">
          <div className="flex h-24 items-end">
            <div
              aria-hidden
              className={cx("w-full rounded", i === data.stages.length - 1 ? "bg-sg-signal-deep" : "bg-sg-signal", worst === i && "outline outline-2 outline-offset-2 outline-sg-leak")}
              style={{ height: `${Math.max(4, Math.round((s.n / max) * 96))}px` }}
            />
          </div>
          <span className={cx("font-mono text-xs tabular-nums", i === 0 ? "text-sg-ink" : "text-sg-leak-text")}>
            {i === 0 ? n(s.n) : `−${n(Math.max(0, data.stages[i - 1]!.n - s.n))}`}
          </span>
          <span className="truncate text-xs text-sg-ink-2" title={s.label}>{s.label}<span className="sr-only">: {n(s.n)} people</span></span>
        </li>
      ))}
    </ol>
  );
}
