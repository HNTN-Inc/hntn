import type { ReactNode } from "react";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export interface SidebarItem {
  key: string;
  label: string;
  href: string;
  badge?: number | null;
  badgeLabel?: string;
}

/**
 * The v2 dark sidebar: brand + site switcher on top, 6 main items, a divider, Reports and Settings,
 * and tag status + consent at the bottom. Links are plain <a>s; the app passes its own Link via `link`.
 */
export function Sidebar({
  brand, switcher, main, more, active, status, link: L = DefaultLink, before,
}: {
  brand: ReactNode;
  switcher: ReactNode;
  main: SidebarItem[];
  more: SidebarItem[];
  active: string | null;
  status: ReactNode;
  link?: LinkComp;
  before?: ReactNode;
}) {
  return (
    <nav aria-label="Main" className="flex h-full flex-col gap-1 bg-sg-ink px-3.5 py-5 text-sg-night-text">
      <div className="flex items-center gap-2.5 px-2 pb-3.5">{brand}</div>
      {before}
      <div className="mb-2.5">{switcher}</div>
      <ul className="flex flex-col gap-1">
        {main.map((n) => (
          <li key={n.key}>
            <L
              href={n.href}
              aria-current={n.key === active ? "page" : undefined}
              className={cx(
                "flex min-h-10 items-center justify-between rounded-control px-2.5 py-2 text-[15px] no-underline",
                "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sg-glow",
                n.key === active ? "bg-sg-signal font-semibold text-white" : "font-medium text-sg-night-text hover:bg-sg-night-2",
              )}
            >
              <span>{n.label}</span>
              {n.badge ? (
                <span className="rounded-full bg-sg-badge px-[7px] py-px text-xs font-semibold text-sg-ink" aria-label={n.badgeLabel ?? `${n.badge} to do`}>
                  {n.badge > 99 ? "99+" : n.badge}
                </span>
              ) : null}
            </L>
          </li>
        ))}
      </ul>
      <div aria-hidden className="mx-1 my-3 h-px bg-sg-night-line" />
      <ul className="flex flex-col gap-0.5">
        {more.map((n) => (
          <li key={n.key}>
            <L
              href={n.href}
              aria-current={n.key === active ? "page" : undefined}
              className={cx(
                "block min-h-9 rounded-control px-2.5 py-2 text-sm no-underline",
                "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sg-glow",
                n.key === active ? "bg-sg-signal font-semibold text-white" : "text-sg-night-text hover:bg-sg-night-2",
              )}
            >
              {n.label}
            </L>
          </li>
        ))}
      </ul>
      <div className="mt-auto pt-4">{status}</div>
    </nav>
  );
}

type LinkComp = (p: { href: string; className?: string; children: ReactNode; "aria-current"?: "page" }) => ReactNode;
const DefaultLink: LinkComp = ({ children, ...p }) => <a {...p}>{children}</a>;

/** Tabs under a page title. Real links (each tab has a URL), current one marked for screen readers. */
export function Tabs({ tabs, active, link: L = DefaultLink, label }: { tabs: { key: string; label: string; href: string; badge?: number | null }[]; active: string; link?: LinkComp; label: string }) {
  return (
    <nav aria-label={label} className="-mx-1 overflow-x-auto">
      <ul className="flex min-w-max gap-1 border-b border-sg-line px-1">
        {tabs.map((t) => (
          <li key={t.key}>
            <L
              href={t.href}
              aria-current={t.key === active ? "page" : undefined}
              className={cx(
                "-mb-px inline-flex min-h-11 items-center gap-2 border-b-2 px-3 text-sm no-underline",
                "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sg-signal",
                t.key === active ? "border-sg-signal font-semibold text-sg-ink" : "border-transparent text-sg-ink-2 hover:text-sg-ink",
              )}
            >
              {t.label}
              {t.badge ? <span className="rounded-full bg-sg-leak-tint px-2 text-xs font-semibold text-sg-leak-text">{t.badge}</span> : null}
            </L>
          </li>
        ))}
      </ul>
    </nav>
  );
}
