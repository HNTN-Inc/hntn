/** App navigation (spec §8.3). `phase` = the build phase that brings the page to life. */
export const NAV = [
  { slug: "overview", label: "Overview", phase: 3 },
  { slug: "needs-you", label: "Needs you", phase: 5 },
  { slug: "leads", label: "Leads", phase: 3 },
  { slug: "journeys", label: "Journeys", phase: 5 },
  { slug: "sources", label: "Sources", phase: 3 },
  { slug: "map", label: "Map", phase: 5 },
  { slug: "leaks", label: "Leaks", phase: 5 },
  { slug: "website", label: "Website", phase: 3 },
  { slug: "tracking", label: "Tracking", phase: 3 },
  { slug: "fixes", label: "Fixes", phase: 6 },
  { slug: "ai-changes", label: "AI changes", phase: 6 },
  { slug: "ask", label: "Ask", phase: 5 },
  { slug: "reports", label: "Reports", phase: 7 },
  { slug: "settings", label: "Settings", phase: 3 },
] as const;
export type NavSlug = (typeof NAV)[number]["slug"];
