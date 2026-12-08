import type { ReactNode } from "react";
import { Logo } from "@hntn/sigmere-ui";

const APP = process.env.NEXT_PUBLIC_APP_URL ?? "https://app.sigmere.com";
const WRAP = "mx-auto w-full max-w-[760px] px-4 sm:px-8";

/** Simple text page (privacy, terms, contact) with the site's header and footer. */
export function TextPage({ title, updated, children }: { title: string; updated?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-sg-paper text-sg-ink">
      <header className="border-b border-sg-line bg-sg-surface">
        <div className="mx-auto flex w-full max-w-[1200px] items-center justify-between gap-4 px-4 py-3 sm:px-8">
          <a href="/" aria-label="Sigmere home" className="inline-flex min-h-11 items-center"><Logo height={26} /></a>
          <a href={`${APP}/login`} className="inline-flex min-h-11 items-center px-2 text-[15px] font-medium text-sg-ink-2 no-underline hover:text-sg-signal-deep">Sign in</a>
        </div>
      </header>
      <main id="main" className={`${WRAP} flex-1 py-12 sm:py-16`}>
        <h1 className="m-0 font-display text-[36px] font-semibold leading-[1.1] tracking-[-0.02em] sm:text-[44px]">{title}</h1>
        {updated && <p className="mt-2 text-sm text-sg-muted">Last updated {updated}</p>}
        <div className="prose-sg mt-8 flex flex-col gap-4 text-[17px] leading-relaxed text-sg-ink-2 [&_a]:text-sg-signal-deep [&_a]:underline [&_h2]:mb-0 [&_h2]:mt-6 [&_h2]:font-sans [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-sg-ink [&_li]:mt-1 [&_p]:m-0 [&_ul]:m-0 [&_ul]:pl-5">
          {children}
        </div>
      </main>
      <footer className="bg-sg-ink text-[#C9D1CF]">
        <div className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center justify-between gap-6 px-4 py-8 text-sm sm:px-8">
          <Logo variant="reverse" height={22} />
          <nav aria-label="Footer" className="flex flex-wrap items-center gap-6">
            <a href="/privacy" className="inline-flex min-h-11 items-center text-[#C9D1CF] hover:text-white">Privacy</a>
            <a href="/terms" className="inline-flex min-h-11 items-center text-[#C9D1CF] hover:text-white">Terms</a>
            <a href="/contact" className="inline-flex min-h-11 items-center text-[#C9D1CF] hover:text-white">Contact</a>
            <span>© 2026 HNTN Inc.</span>
          </nav>
        </div>
      </footer>
    </div>
  );
}
