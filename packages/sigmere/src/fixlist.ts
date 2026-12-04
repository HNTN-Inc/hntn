/**
 * Fix list (v2 §6): every drop-off, alert and tracking problem in one list, ranked by money.
 * Order: anything critical (the tag is silent, tracking is broken: every other number depends on it),
 * then money at stake (~$ a month, highest first), then people lost, then the rest by severity.
 */
export interface FixItem {
  id: string;
  /** ~ cents a month at stake, when it can be priced */
  cents: number | null;
  /** people lost a month, for drop-offs that can't be priced yet */
  people: number | null;
  severity: string;
}

const SEV: Record<string, number> = { critical: 0, high: 1, warning: 2, medium: 2, info: 3, low: 3 };

export function rankFixes<T extends FixItem>(items: T[]): T[] {
  const key = (x: T) => [x.severity === "critical" ? 0 : 1, -(x.cents ?? -1), -(x.people ?? -1), SEV[x.severity] ?? 9] as const;
  return [...items].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i]! - kb[i]!;
    return 0;
  });
}
