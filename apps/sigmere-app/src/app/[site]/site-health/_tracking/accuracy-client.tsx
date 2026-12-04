"use client";
import { useState, useTransition } from "react";
import { setMissedStatus } from "./actions";

const LABEL: Record<string, string> = { open: "Open", explained: "Explained", fixed: "Fixed" };

export function MissedStatus({ id, status, canEdit }: { id: string; status: string; canEdit: boolean }) {
  const [value, setValue] = useState(status);
  const [pending, start] = useTransition();
  if (!canEdit) return <span className="text-sm">{LABEL[value] ?? value}</span>;
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="sr-only">Status</span>
      <select
        value={value}
        disabled={pending}
        onChange={(e) => {
          const v = e.target.value;
          setValue(v);
          start(async () => { const r = await setMissedStatus(id, v); if (!r.ok) setValue(status); });
        }}
        className="min-h-11 rounded-control border border-sg-line bg-sg-surface px-2"
      >
        {Object.entries(LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
    </label>
  );
}
