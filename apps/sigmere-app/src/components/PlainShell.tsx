import Link from "next/link";
import { Logo } from "@hntn/sigmere-ui";
import { PageTitle } from "@/components/report";

/** Pages outside a site (agency, developers): logo, a way back, a title. */
export function PlainShell({ back, title, sub, children, links }: { back?: string; title: string; sub?: string; children: React.ReactNode; links?: { href: string; label: string }[] }) {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-6 lg:px-8">
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <Logo height={22} />
        {back && <Link href={back} className="inline-flex min-h-11 items-center text-sm text-sg-ink-2 underline underline-offset-4">Back</Link>}
        <nav aria-label="Agency" className="ml-auto flex flex-wrap gap-3">
          {links?.map((l) => <Link key={l.href} href={l.href} className="inline-flex min-h-11 items-center text-sm font-medium text-sg-signal-deep underline underline-offset-4">{l.label}</Link>)}
        </nav>
      </div>
      <PageTitle title={title} sub={sub} />
      {children}
    </main>
  );
}
