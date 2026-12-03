import Link from "next/link";
import { Logo } from "@hntn/sigmere-ui";

const STEPS = [
  { slug: "install", label: "Website" },
  { slug: "business", label: "We read your business" },
  { slug: "connect", label: "Connect" },
];

export function StepHeader({ siteId, step }: { siteId: string; step: 1 | 2 | 3 }) {
  return (
    <header className="flex flex-wrap items-center gap-4">
      <Logo height={26} />
      <nav aria-label="Setup steps" className="ml-auto flex flex-wrap items-center gap-1 text-sm">
        {STEPS.map((s, i) => {
          const n = i + 1;
          const current = n === step;
          return (
            <Link
              key={s.slug}
              href={`/start/${siteId}/${s.slug}`}
              aria-current={current ? "step" : undefined}
              className={`flex min-h-11 items-center rounded-control px-3 ${current ? "bg-sg-signal-tint font-semibold text-sg-signal-deep" : "text-sg-ink-2 hover:bg-sg-line-soft"}`}
            >
              <span className="mr-1 tabular-nums">{n}</span>
              <span className={current ? "" : "hidden sm:inline"}>{s.label}</span>
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
