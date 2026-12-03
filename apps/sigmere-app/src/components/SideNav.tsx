"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV } from "@/lib/nav";

const PHONE_TABS = ["overview", "needs-you", "leads", "tracking", "settings"];

export function SideNav({ siteId, compact = false }: { siteId: string; compact?: boolean }) {
  const path = usePathname();
  const items = compact ? NAV.filter((n) => PHONE_TABS.includes(n.slug)) : NAV;
  return (
    <nav aria-label="Main" className={compact ? "grid grid-cols-5" : "mt-4 flex flex-col gap-0.5 px-3"}>
      {items.map((n) => {
        const href = `/${siteId}/${n.slug}`;
        const active = path === href;
        return (
          <Link
            key={n.slug}
            href={href}
            aria-current={active ? "page" : undefined}
            className={
              compact
                ? `flex min-h-14 items-center justify-center px-1 text-center text-xs ${active ? "font-semibold text-sg-signal" : "text-sg-ink-2"}`
                : `flex min-h-11 items-center rounded-control px-3 text-sm ${active ? "bg-sg-signal-tint font-semibold text-sg-signal-deep" : "text-sg-ink-2 hover:bg-sg-line-soft"}`
            }
          >
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}
