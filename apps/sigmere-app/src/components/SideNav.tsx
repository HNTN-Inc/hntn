"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Sidebar, type SidebarItem } from "@hntn/sigmere-ui";
import { withFilters } from "@hntn/sigmere";
import type { ReactNode } from "react";
import { MAIN_NAV, MORE_NAV } from "@/lib/nav";

export interface Badges { fix: number; health: number }

const AppLink = ({ href, className, children, ...rest }: { href: string; className?: string; children: ReactNode; "aria-current"?: "page" }) => (
  <Link href={href} className={className} aria-current={rest["aria-current"]}>{children}</Link>
);

function useNav(siteId: string, badges: Badges) {
  const path = usePathname();
  const sp = useSearchParams();
  const active = path.split("/")[2] ?? null;
  // Links between views carry the filters.
  const href = (slug: string) => withFilters(`/${siteId}/${slug}`, new URLSearchParams(sp.toString()));
  const item = (n: { slug: string; label: string; badge?: "fix" | "health" }): SidebarItem => ({
    key: n.slug, label: n.label, href: href(n.slug),
    badge: n.badge ? badges[n.badge] : null,
    badgeLabel: n.badge === "fix" ? `${badges.fix} to do` : n.badge === "health" ? `${badges.health} open problems` : undefined,
  });
  return { active, main: MAIN_NAV.map(item), more: MORE_NAV.map(item) };
}

export function SideNav({ siteId, badges, brand, switcher, status, before }: { siteId: string; badges: Badges; brand: ReactNode; switcher: ReactNode; status: ReactNode; before?: ReactNode }) {
  const { active, main, more } = useNav(siteId, badges);
  return <Sidebar brand={brand} switcher={switcher} main={main} more={more} active={active} status={status} link={AppLink} before={before} />;
}

/** Phones: 4 main items + More (the rest), fixed at the bottom. */
export function PhoneNav({ siteId, badges }: { siteId: string; badges: Badges }) {
  const { active, main, more } = useNav(siteId, badges);
  const first = main.slice(0, 4);
  const rest = [...main.slice(4), ...more];
  const restActive = rest.some((n) => n.key === active);
  return (
    <nav aria-label="Main" className="grid grid-cols-5 bg-sg-ink text-sg-night-text">
      {first.map((n) => (
        <Link key={n.key} href={n.href} aria-current={n.key === active ? "page" : undefined}
          className={`relative flex min-h-14 items-center justify-center px-1 text-center text-xs ${n.key === active ? "font-semibold text-white" : ""}`}>
          {n.key === "journey-map" ? "Journeys" : n.label}
          {n.badge ? <span className="absolute right-1 top-1.5 rounded-full bg-sg-badge px-1.5 text-[10px] font-semibold text-sg-ink" aria-label={n.badgeLabel}>{n.badge}</span> : null}
        </Link>
      ))}
      <details className="group relative">
        <summary className={`flex min-h-14 cursor-pointer list-none items-center justify-center text-xs ${restActive ? "font-semibold text-white" : ""}`}>More</summary>
        <ul className="absolute bottom-full right-1 mb-1 w-48 rounded-card bg-sg-night-2 p-1.5 shadow-lg">
          {rest.map((n) => (
            <li key={n.key}>
              <Link href={n.href} aria-current={n.key === active ? "page" : undefined} className={`flex min-h-11 items-center justify-between rounded-control px-3 text-sm ${n.key === active ? "bg-sg-signal text-white" : ""}`}>
                {n.label}
                {n.badge ? <span className="rounded-full bg-sg-badge px-1.5 text-xs font-semibold text-sg-ink" aria-label={n.badgeLabel}>{n.badge}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      </details>
    </nav>
  );
}
