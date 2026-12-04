import type { ReactNode } from "react";
import { AREA_ACTIONS, type Area, type AreaAction } from "@hntn/sigmere";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
type LinkComp = (p: { href: string; className?: string; children: ReactNode; "aria-current"?: "true"; "aria-label"?: string; scroll?: boolean; style?: { background: string; color: string } }) => ReactNode;
const A: LinkComp = ({ children, scroll: _s, ...p }) => <a {...p}>{children}</a>;

/** Fill colours per action (brand tokens). Untapped is a dashed green outline, not a fill. */
export const AREA_STYLE: Record<AreaAction, { fill: string; text: string; tile: string }> = {
  boost: { fill: "#0B6B58", text: "#FFFFFF", tile: "bg-sg-signal text-white border-sg-signal" },
  hold: { fill: "#EEF0EC", text: "#2E3A40", tile: "bg-sg-line-soft text-sg-ink-2 border-sg-line" },
  reduce: { fill: "#F6D7B5", text: "#8A4A0B", tile: "bg-[#F6D7B5] text-sg-leak-text border-[#F6D7B5]" },
  cut: { fill: "#D9822B", text: "#0F1A1C", tile: "bg-sg-leak text-sg-ink border-sg-leak" },
  untapped: { fill: "transparent", text: "#084C3F", tile: "bg-sg-surface text-sg-signal-deep border-dashed border-2 border-sg-signal" },
};

/** Legend in words. */
export function AreaLegend({ counts }: { counts: Partial<Record<AreaAction, number>> }) {
  const order: AreaAction[] = ["boost", "hold", "reduce", "cut", "untapped"];
  return (
    <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-2 p-0 text-sm">
      {order.map((k) => (
        <li key={k} className="flex items-center gap-2">
          <span aria-hidden className={cx("inline-block size-4 rounded-sm border", AREA_STYLE[k].tile)} />
          <span><span className="font-medium">{AREA_ACTIONS[k].label}</span> <span className="text-sg-muted">({counts[k] ?? 0})</span>: {AREA_ACTIONS[k].words}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Every area as a real button (a link: the selection lives in the URL). Used alone when map shapes
 * aren't loaded, and under the map otherwise, so the map is never the only way in.
 */
export function AreaTiles({ areas, selected, hrefFor, value, styleFor, link: L = A }: {
  areas: Area[];
  selected: string | null;
  hrefFor: (code: string) => string;
  value: (a: Area) => string;
  /** colour by a metric instead of by action */
  styleFor?: (a: Area) => { background: string; color: string } | null;
  link?: LinkComp;
}) {
  return (
    <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2 p-0">
      {areas.map((a) => {
        const st = styleFor?.(a) ?? null;
        return (
        <li key={a.code}>
          <L
            style={st ?? undefined}
            href={hrefFor(a.code)}
            scroll={false}
            aria-current={selected === a.code ? "true" : undefined}
            aria-label={`${a.code}: ${AREA_ACTIONS[a.action].label}, ${value(a)}`}
            className={cx(
              "flex min-h-16 flex-col justify-between rounded-control border p-2 no-underline",
              "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sg-signal",
              st ? "border-transparent" : AREA_STYLE[a.action].tile,
              selected === a.code && "ring-2 ring-sg-ink ring-offset-2",
            )}
          >
            <span className="font-mono text-sm font-semibold">{a.code}</span>
            <span className="text-xs">{value(a)}</span>
          </L>
        </li>
        );
      })}
    </ul>
  );
}

/** Share of spend vs share of customers, as two bars. */
export function ShareBars({ spend, customers, unit }: { spend: number; customers: number; unit: string }) {
  const row = (label: string, v: number, cls: string) => (
    <div>
      <div className="flex justify-between text-sm"><span className="text-sg-ink-2">{label}</span><span className="font-mono">{Math.round(v * 1000) / 10}%</span></div>
      <div aria-hidden className="mt-1 h-2 rounded-full bg-sg-line-soft"><div className={cx("h-2 rounded-full", cls)} style={{ width: `${Math.max(1, Math.min(100, v * 100))}%` }} /></div>
    </div>
  );
  return (
    <div className="flex flex-col gap-2">
      {row("Share of ad spend", spend, "bg-sg-leak")}
      {row(`Share of ${unit}`, customers, "bg-sg-signal")}
    </div>
  );
}

export function ActionBadge({ action }: { action: AreaAction }) {
  return <span className={cx("inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold", AREA_STYLE[action].tile)}>{AREA_ACTIONS[action].label}</span>;
}
