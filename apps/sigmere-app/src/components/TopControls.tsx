"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

const RANGE_PAGES = ["overview", "leads", "sources", "website"];

/** Date range (7/30/90 + compare) and the Simple/Detailed switch, kept in the URL so links share the view. */
export function TopControls() {
  const path = usePathname();
  const sp = useSearchParams();
  const page = path.split("/")[2] ?? "";
  if (!RANGE_PAGES.includes(page)) return null;
  const href = (k: string, v: string | null) => {
    const q = new URLSearchParams(sp.toString());
    if (v === null) q.delete(k);
    else q.set(k, v);
    const s = q.toString();
    return s ? `${path}?${s}` : path;
  };
  const range = sp.get("range") ?? "30";
  const compare = sp.get("compare") === "1";
  const detailed = sp.get("view") === "detailed";
  const pill = (on: boolean) =>
    `inline-flex min-h-11 items-center rounded-control px-3 text-sm ${on ? "bg-sg-signal-tint font-semibold text-sg-signal-deep" : "text-sg-ink-2 hover:bg-sg-line-soft"}`;

  return (
    <div className="flex flex-wrap items-center gap-1">
      <nav aria-label="Date range" className="flex gap-1">
        {["7", "30", "90"].map((r) => (
          <Link key={r} href={href("range", r === "30" ? null : r)} aria-current={range === r ? "true" : undefined} className={pill(range === r)}>
            {r} days
          </Link>
        ))}
      </nav>
      <Link href={href("compare", compare ? null : "1")} aria-pressed={compare} className={pill(compare)}>
        Compare
      </Link>
      {page === "overview" && (
        <nav aria-label="Detail level" className="ml-1 flex gap-1 border-l border-sg-line pl-2">
          <Link href={href("view", null)} aria-current={!detailed ? "true" : undefined} className={pill(!detailed)}>Simple</Link>
          <Link href={href("view", "detailed")} aria-current={detailed ? "true" : undefined} className={pill(detailed)}>Detailed</Link>
        </nav>
      )}
    </div>
  );
}

export function SiteSwitcher({ sites, current }: { sites: { id: string; domain: string }[]; current: string }) {
  const router = useRouter();
  const path = usePathname();
  const page = path.split("/")[2] ?? "overview";
  return (
    <>
      <label htmlFor="site-switch" className="sr-only">Site</label>
      <select
        id="site-switch"
        value={current}
        onChange={(e) => router.push(`/${e.target.value}/${page}`)}
        className="min-h-11 w-full rounded-control border border-sg-line bg-sg-surface px-3 text-sm"
        disabled={sites.length < 2}
      >
        {sites.map((s) => <option key={s.id} value={s.id}>{s.domain}</option>)}
      </select>
    </>
  );
}
