"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { withFilters } from "@hntn/sigmere";

/** Site switcher (sidebar top): name + business line, opens a list of your sites. Stays on the same page and filters. */
export function SiteSwitcher({ sites, current, sub }: { sites: { id: string; domain: string }[]; current: string; sub: string }) {
  const path = usePathname();
  const sp = useSearchParams();
  const page = path.split("/")[2] ?? "overview";
  const me = sites.find((s) => s.id === current);
  const box = "flex min-h-11 w-full items-center justify-between rounded-button border border-sg-night-line bg-sg-night-2 px-2.5 py-2 text-left text-white";
  const label = (
    <span className="min-w-0">
      <span className="block truncate text-sm font-semibold">{me?.domain}</span>
      <span className="block truncate text-xs text-sg-night-muted">{sub}</span>
    </span>
  );
  if (sites.length < 2) return <div className={box}>{label}</div>;
  return (
    <details className="group relative">
      <summary className={`${box} cursor-pointer list-none`} aria-label={`Site: ${me?.domain}. Switch site`}>
        {label}
        <span aria-hidden className="ml-2">▾</span>
      </summary>
      <ul className="absolute inset-x-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-button border border-sg-night-line bg-sg-night-2 p-1 shadow-lg">
        {sites.map((s) => (
          <li key={s.id}>
            <Link href={withFilters(`/${s.id}/${page}`, new URLSearchParams(sp.toString()))} aria-current={s.id === current ? "page" : undefined}
              className={`flex min-h-11 items-center rounded-control px-2.5 text-sm ${s.id === current ? "font-semibold text-white" : "text-sg-night-text hover:bg-sg-ink"}`}>
              {s.domain}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Overview's Simple / Detailed switch (kept in the URL). */
export function DetailSwitch() {
  const path = usePathname();
  const sp = useSearchParams();
  const detailed = sp.get("view") === "detailed";
  const href = (v: string | null) => {
    const q = new URLSearchParams(sp.toString());
    if (v) q.set("view", v);
    else q.delete("view");
    const s = q.toString();
    return s ? `${path}?${s}` : path;
  };
  const pill = (on: boolean) => `inline-flex min-h-10 items-center rounded-control px-3 text-sm ${on ? "bg-sg-surface font-semibold text-sg-ink shadow-sm" : "text-sg-muted"}`;
  return (
    <nav aria-label="Detail level" className="flex gap-1 rounded-button bg-sg-line-soft p-[3px]">
      <Link href={href(null)} aria-current={!detailed ? "true" : undefined} className={pill(!detailed)}>Simple</Link>
      <Link href={href("detailed")} aria-current={detailed ? "true" : undefined} className={pill(detailed)}>Detailed</Link>
    </nav>
  );
}
