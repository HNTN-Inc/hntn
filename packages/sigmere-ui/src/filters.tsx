"use client";
/**
 * Global filter bar + useFilters(). State lives in the URL (see @hntn/sigmere filters.ts), so it
 * survives reloads and page changes and Back works. No page keeps its own filter state.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  DIMS, FILTER_PARAMS, PRESETS, QUICK, dimLabel, filtersToQuery, parseFilters, valueLabel,
  type Dim, type Filters, type Preset, type Quick,
} from "@hntn/sigmere/filters";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function useFilters() {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const filters = useMemo(() => parseFilters(new URLSearchParams(sp.toString())), [sp]);
  /** Replace the filter params, keep the page's own (?tab=, ?view=). */
  const apply = useCallback(
    (next: Filters) => {
      const q = filtersToQuery(next);
      const own = new URLSearchParams(sp.toString());
      for (const k of [...FILTER_PARAMS, "compare"]) own.delete(k);
      for (const [k, v] of own) q.set(k, v);
      const s = q.toString();
      router.push(s ? `${path}?${s}` : path, { scroll: false });
    },
    [router, path, sp],
  );
  const set = useCallback((patch: Partial<Filters>) => apply({ ...filters, ...patch }), [apply, filters]);
  const setDim = useCallback(
    (d: Dim, v: string | null) => {
      const dims = { ...filters.dims };
      if (v) dims[d] = v;
      else delete dims[d];
      apply({ ...filters, dims });
    },
    [apply, filters],
  );
  const query = filtersToQuery(filters).toString();
  return { filters, query, set, setDim, apply };
}

export interface SavedView { id: string; name: string; query: string; shared: boolean; mine: boolean }
interface Value { v: string; label: string; n: number }

/**
 * @param endpoint  base URL for picker values and saved views, e.g. /api/sites/{id}
 * @param multiDomain show the Website dimension (only when visits come from more than one domain)
 * @param labels  display names for values already in the URL (campaign ids → names)
 */
export function FilterBar({ endpoint, multiDomain, labels = {} }: { endpoint: string; multiDomain: boolean; labels?: Record<string, string> }) {
  const { filters, query, set, setDim, apply } = useFilters();
  const [open, setOpen] = useState(false);
  const dims = DIMS.filter((d) => d.key !== "site" || multiDomain);
  const [dim, setDimPick] = useState<Dim>(dims.find((d) => d.key === "camp")?.key ?? "plat");
  const chips = (Object.keys(filters.dims) as Dim[]).filter((d) => DIMS.some((x) => x.key === d));
  const nameOf = (d: Dim, v: string) => labels[`${d}:${v}`] ?? valueLabel(d, v);

  return (
    <div role="search" aria-label="Filter data" className="relative flex flex-col gap-2.5 rounded-card border border-sg-line bg-sg-surface px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <DateControl filters={filters} onChange={(p) => set(p)} />
        <label className="flex min-h-10 items-center gap-1.5 px-1.5 text-[13px] text-sg-ink-2">
          <input type="checkbox" checked={filters.cmp} onChange={() => set({ cmp: !filters.cmp })} className="size-[18px] accent-sg-signal" />
          vs previous period
        </label>
        <span aria-hidden className="mx-1 hidden h-6 w-px bg-sg-line sm:block" />
        <QuickSwitch value={filters.q} onChange={(q) => set({ q })} />
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="sg-filter-picker"
          className="min-h-10 rounded-button border border-dashed border-sg-line-strong bg-sg-surface px-3 text-sm font-semibold text-sg-signal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sg-signal"
        >
          + Add filter
        </button>
        <SavedViews endpoint={endpoint} query={query} onApply={(q) => apply(parseFilters(new URLSearchParams(q)))} />
      </div>

      {(chips.length > 0 || filters.q !== "all") && (
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((d) => (
            <span key={d} className="inline-flex min-h-8 items-center gap-0.5 rounded-full bg-sg-signal-tint pl-2.5 pr-1 text-[13px] text-sg-signal-deep">
              <span><span className="text-sg-ink-2">{dimLabel(d)}</span> is <b>{nameOf(d, filters.dims[d]!)}</b></span>
              <button type="button" onClick={() => setDim(d, null)} aria-label={`Remove ${dimLabel(d)} filter`} className="min-h-7 min-w-7 rounded-full hover:bg-sg-surface">✕</button>
            </span>
          ))}
          <button type="button" onClick={() => apply({ ...filters, q: "all", dims: {} })} className="min-h-8 px-2 text-[13px] text-sg-muted underline">
            Clear
          </button>
        </div>
      )}

      {open && (
        <Picker
          dims={dims}
          dim={dim}
          setDim={setDimPick}
          endpoint={endpoint}
          query={query}
          nameOf={nameOf}
          onPick={(d, v) => {
            setOpen(false);
            setDim(d, v);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

function DateControl({ filters, onChange }: { filters: Filters; onChange: (p: Partial<Filters>) => void }) {
  const [custom, setCustom] = useState(filters.range === "custom");
  const [from, setFrom] = useState(filters.from ?? "");
  const [to, setTo] = useState(filters.to ?? "");
  const id = useId();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex min-h-10 items-center gap-1.5 rounded-button border border-sg-line pl-2.5 pr-1 text-sm">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className="text-sg-muted">
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M3 10h18M8 3v4M16 3v4" />
        </svg>
        <span className="sr-only">Date range</span>
        <select
          value={custom ? "custom" : filters.range}
          onChange={(e) => {
            const v = e.target.value as Preset;
            if (v === "custom") return setCustom(true);
            setCustom(false);
            onChange({ range: v, from: null, to: null });
          }}
          className="min-h-[38px] border-0 bg-transparent font-semibold text-sg-ink"
        >
          {PRESETS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
      </label>
      {custom && (
        <form
          className="flex flex-wrap items-center gap-1.5 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (from && to && from <= to) onChange({ range: "custom", from, to });
          }}
        >
          <label htmlFor={`${id}-f`} className="sr-only">From</label>
          <input id={`${id}-f`} type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} required className="min-h-10 rounded-control border border-sg-line px-2" />
          <span aria-hidden>–</span>
          <label htmlFor={`${id}-t`} className="sr-only">To</label>
          <input id={`${id}-t`} type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} required className="min-h-10 rounded-control border border-sg-line px-2" />
          <button className="min-h-10 rounded-control border border-sg-line px-3 font-medium">Apply</button>
        </form>
      )}
    </div>
  );
}

function QuickSwitch({ value, onChange }: { value: Quick; onChange: (q: Quick) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const idx = QUICK.findIndex((q) => q.key === value);
  return (
    <div
      role="radiogroup"
      aria-label="Traffic"
      className="flex flex-wrap gap-1 rounded-button bg-sg-line-soft p-[3px]"
      onKeyDown={(e) => {
        const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        const n = (idx + d + QUICK.length) % QUICK.length;
        refs.current[n]?.focus();
        onChange(QUICK[n]!.key);
      }}
    >
      {QUICK.map((q, i) => (
        <button
          key={q.key}
          ref={(el) => { refs.current[i] = el; }}
          type="button"
          role="radio"
          aria-checked={q.key === value}
          tabIndex={q.key === value ? 0 : -1}
          onClick={() => onChange(q.key)}
          className={cx(
            "min-h-[34px] rounded-control px-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sg-signal",
            q.key === value ? "bg-sg-surface font-semibold text-sg-ink shadow-sm" : "font-medium text-sg-muted",
          )}
        >
          {q.label}
        </button>
      ))}
    </div>
  );
}

function Picker({
  dims, dim, setDim, endpoint, query, nameOf, onPick, onClose,
}: {
  dims: readonly { key: Dim; label: string }[];
  dim: Dim;
  setDim: (d: Dim) => void;
  endpoint: string;
  query: string;
  nameOf: (d: Dim, v: string) => string;
  onPick: (d: Dim, v: string) => void;
  onClose: () => void;
}) {
  const [state, setState] = useState<{ status: "loading" | "ok" | "error"; values: Value[] }>({ status: "loading", values: [] });
  const [search, setSearch] = useState("");
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  useEffect(() => {
    let live = true;
    setState({ status: "loading", values: [] });
    setSearch("");
    const q = new URLSearchParams(query);
    q.set("dim", dim);
    fetch(`${endpoint}/filter-values?${q}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((j: { data: Value[] }) => live && setState({ status: "ok", values: j.data }))
      .catch(() => live && setState({ status: "error", values: [] }));
    return () => { live = false; };
  }, [dim, endpoint, query]);
  const shown = state.values.filter((v) => !search || `${v.label} ${v.v}`.toLowerCase().includes(search.toLowerCase()));
  const label = dimLabel(dim).toLowerCase();

  return (
    <div
      id="sg-filter-picker"
      role="dialog"
      aria-label="Add a filter"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      className={cx(
        "overflow-hidden rounded-card border border-sg-line bg-sg-surface",
        // phones: full-width sheet from the bottom; wider screens: inline panel
        "fixed inset-x-0 bottom-0 z-40 max-h-[80dvh] overflow-y-auto rounded-b-none shadow-lg sm:static sm:z-auto sm:max-h-none sm:rounded-b-card sm:shadow-none",
        "grid grid-cols-1 sm:grid-cols-[200px_minmax(0,1fr)]",
      )}
    >
      <div className="flex items-center justify-between border-b border-sg-line px-3 py-2 sm:hidden">
        <span className="font-semibold">Add a filter</span>
        <button type="button" onClick={onClose} className="min-h-11 min-w-11" aria-label="Close">✕</button>
      </div>
      <ul className="flex gap-0.5 overflow-x-auto bg-sg-paper p-1.5 sm:flex-col">
        {dims.map((d, i) => (
          <li key={d.key} className="shrink-0">
            <button
              ref={i === 0 ? first : undefined}
              type="button"
              aria-pressed={d.key === dim}
              onClick={() => setDim(d.key)}
              className={cx("min-h-9 w-full rounded-control px-2.5 text-left text-sm", d.key === dim ? "bg-sg-surface font-semibold" : "hover:bg-sg-surface")}
            >
              {d.label}
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2 p-3">
        <label className="text-xs font-semibold text-sg-muted">
          Search {label}
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Type to search"
            className="mt-1 block min-h-[38px] w-full rounded-control border border-sg-line px-2.5 text-sm font-normal text-sg-ink"
          />
        </label>
        <div aria-live="polite" className="flex flex-wrap gap-1.5">
          {state.status === "loading" && <p className="text-sm text-sg-muted">Loading {label}s…</p>}
          {state.status === "error" && <p className="text-sm text-sg-leak-text">Couldn&apos;t load the {label} list. Close and try again.</p>}
          {state.status === "ok" && shown.length === 0 && (
            <p className="text-sm text-sg-ink-2">
              {state.values.length === 0 ? `No ${label} data for these dates and filters yet.` : `Nothing matches “${search}”.`}
            </p>
          )}
          {state.status === "ok" &&
            shown.slice(0, 40).map((v) => (
              <button
                key={v.v}
                type="button"
                onClick={() => onPick(dim, v.v)}
                className="min-h-9 rounded-full border border-sg-line bg-sg-surface px-3 text-sm hover:border-sg-ink-2"
              >
                {v.label === v.v ? nameOf(dim, v.v) : v.label} <span className="text-xs text-sg-muted">{v.n.toLocaleString("en-CA")}</span>
              </button>
            ))}
        </div>
        {state.status === "ok" && shown.length > 40 && <p className="text-xs text-sg-muted">Showing the top 40. Search to find others.</p>}
      </div>
    </div>
  );
}

function SavedViews({ endpoint, query, onApply }: { endpoint: string; query: string; onApply: (q: string) => void }) {
  const [views, setViews] = useState<SavedView[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => {
    fetch(`${endpoint}/views`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j: { data: SavedView[] }) => setViews(j.data))
      .catch(() => setViews([]));
  }, [endpoint]);
  useEffect(load, [load]);
  const current = views?.find((v) => v.query === query) ?? null;
  const id = useId();

  return (
    <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
      <label htmlFor={id} className="text-[13px] text-sg-muted">Saved view</label>
      <select
        id={id}
        value={current?.id ?? ""}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "__save") return setSaving(true);
          if (v === "") return onApply("");
          const view = views?.find((x) => x.id === v);
          if (view) onApply(view.query);
        }}
        className="min-h-10 rounded-button border border-sg-line bg-sg-surface px-2 text-sm font-medium"
      >
        <option value="">None</option>
        {views?.map((v) => <option key={v.id} value={v.id}>{v.name}{v.shared && !v.mine ? " (shared)" : ""}</option>)}
        <option value="__save">+ Save current view</option>
      </select>
      {current?.mine && (
        <button
          type="button"
          className="min-h-10 px-1 text-[13px] text-sg-muted underline"
          onClick={async () => {
            const r = await fetch(`${endpoint}/views?id=${current.id}`, { method: "DELETE" });
            setMsg(r.ok ? `Deleted “${current.name}”` : "Couldn't delete it");
            load();
          }}
        >
          Delete
        </button>
      )}
      {saving && (
        <form
          className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto"
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const r = await fetch(`${endpoint}/views`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ name: fd.get("name"), shared: fd.get("shared") === "on", query }),
            });
            const j = await r.json().catch(() => null);
            setMsg(r.ok ? "Saved" : j?.error?.message ?? "Couldn't save it");
            if (r.ok) { setSaving(false); load(); }
          }}
        >
          <label className="sr-only" htmlFor={`${id}-n`}>View name</label>
          <input id={`${id}-n`} name="name" required maxLength={60} placeholder="Name this view" autoFocus className="min-h-10 rounded-control border border-sg-line px-2 text-sm" />
          <label className="flex min-h-10 items-center gap-1 text-[13px] text-sg-ink-2"><input type="checkbox" name="shared" className="size-4 accent-sg-signal" /> Share with my team</label>
          <button className="min-h-10 rounded-control border border-sg-line px-3 text-sm font-medium">Save</button>
          <button type="button" onClick={() => setSaving(false)} className="min-h-10 px-2 text-sm text-sg-muted underline">Cancel</button>
        </form>
      )}
      <span role="status" className="text-[13px] text-sg-muted">{msg}</span>
    </div>
  );
}
