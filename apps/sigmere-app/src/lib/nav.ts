/**
 * App navigation (v2: 13 items → 6, plus Reports and Settings below a divider).
 * Ask lives in the top bar; its page stays at /ask but isn't in the menu.
 */
export const MAIN_NAV = [
  { slug: "overview", label: "Overview" },
  { slug: "journey-map", label: "Journey Map", short: "Journeys" },
  { slug: "customers", label: "Customers" },
  { slug: "fix-list", label: "Fix list", badge: "fix" as const },
  { slug: "sources", label: "Sources" },
  { slug: "site-health", label: "Site health", badge: "health" as const },
] as const;
export const MORE_NAV = [
  { slug: "reports", label: "Reports" },
  { slug: "settings", label: "Settings" },
] as const;

/** Pages that are still "not built yet" placeholders (catch-all route), with what brings them. */
export const PLACEHOLDERS: Record<string, { label: string; when: string }> = {
  ask: { label: "Ask", when: "with the AI phase" },
  reports: { label: "Reports", when: "with the reports phase (weekly email and monthly PDF)" },
};

/** Tabs inside each menu item. The first tab is the default. */
export const TABS = {
  "journey-map": [
    { key: "dropoff", label: "Drop-off" },
    { key: "paths", label: "Common paths" },
    { key: "credit", label: "Who gets credit" },
  ],
  customers: [
    { key: "all", label: "All" },
    { key: "paid", label: "Paid" },
    { key: "booked", label: "Booked" },
    { key: "waiting", label: "Waiting" },
    { key: "dropped", label: "Dropped off" },
  ],
  "fix-list": [
    { key: "todo", label: "To do" },
    { key: "live", label: "Live fixes" },
    { key: "history", label: "History" },
  ],
  sources: [
    { key: "channels", label: "Channels" },
    { key: "campaigns", label: "Campaigns" },
    { key: "search", label: "Search terms" },
    { key: "map", label: "Area map" },
  ],
  "site-health": [
    { key: "website", label: "Website" },
    { key: "tracking", label: "Tracking" },
  ],
} as const;
export type TabbedPage = keyof typeof TABS;

export function tabOf<P extends TabbedPage>(page: P, raw: string | string[] | undefined): (typeof TABS)[P][number]["key"] {
  const v = Array.isArray(raw) ? raw[0] : raw;
  const tabs = TABS[page] as readonly { key: string }[];
  return (tabs.find((t) => t.key === v)?.key ?? tabs[0]!.key) as (typeof TABS)[P][number]["key"];
}
