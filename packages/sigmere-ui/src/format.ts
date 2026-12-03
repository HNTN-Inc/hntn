/**
 * The honesty rules, in one place:
 *  - Missing data shows "—" plus what unlocks it.
 *  - Estimates always show "~" and "est." with their source.
 *  - Revenue has three labelled states that are never mixed silently.
 */
export type ValueState = "real" | "owner" | "local_estimate";

export interface Num {
  value: number | null | undefined;
  /** Where the number came from, e.g. "Sigmere tag", "Google Ads", "CRM". */
  source: string;
  estimate?: boolean;
  /** Shown when value is missing, e.g. "Connect Google Ads". */
  unlock?: string;
}

export const MISSING = "—";

export function fmtNumber(n: number, locale = "en-CA"): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n);
}

export function fmtMoney(cents: number, currency = "CAD", locale = "en-CA"): string {
  const dollars = cents / 100;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    maximumFractionDigits: Math.abs(dollars) >= 100 ? 0 : 2,
    minimumFractionDigits: 0,
  }).format(dollars);
}

export function display(n: Num, fmt: (v: number) => string = fmtNumber): { text: string; note: string } {
  if (n.value === null || n.value === undefined || Number.isNaN(n.value)) {
    return { text: MISSING, note: n.unlock ? `${n.unlock} to see this` : `No data yet · ${n.source}` };
  }
  if (n.estimate) return { text: `~${fmt(n.value)}`, note: `est. · ${n.source}` };
  return { text: fmt(n.value), note: n.source };
}

export function valueStateLabel(state: ValueState, ctx: { industry?: string; city?: string } = {}): string {
  switch (state) {
    case "real":
      return "Won $ · real";
    case "owner":
      return "est. · your value";
    case "local_estimate":
      return `est. · typical ${ctx.industry ?? "business"}${ctx.city ? `, ${ctx.city}` : ""}`;
  }
}

/** Refuses to add revenue from different value states together. */
export function sumRevenue(parts: { cents: number; state: ValueState }[]): { cents: number; state: ValueState } | null {
  if (parts.length === 0) return null;
  const state = parts[0]!.state;
  if (parts.some((p) => p.state !== state)) {
    throw new Error("Revenue value states can't be mixed silently: show them separately.");
  }
  return { cents: parts.reduce((s, p) => s + p.cents, 0), state };
}
