/** @type {import('next').NextConfig} */

// v2 menu: old routes keep working and land on their new home. The query string (filters) is carried over.
const SITE = "/:site([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})";
const OLD_ROUTES = [
  ["leads", "customers"],
  ["leads/:id", "customers/:id"],
  ["journeys", "journey-map"],
  ["needs-you", "fix-list?tab=todo"],
  ["leaks", "fix-list?tab=todo"],
  ["fixes", "fix-list?tab=live"],
  ["ai-changes", "fix-list?tab=history"],
  ["map", "sources?tab=map"],
  ["website", "site-health?tab=website"],
  ["tracking", "site-health?tab=tracking"],
];

const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@hntn/core", "@hntn/sigmere", "@hntn/sigmere-ui"],
  poweredByHeader: false,
  async redirects() {
    return OLD_ROUTES.map(([from, to]) => ({ source: `${SITE}/${from}`, destination: `/:site/${to}`, permanent: false }));
  },
};
export default nextConfig;
