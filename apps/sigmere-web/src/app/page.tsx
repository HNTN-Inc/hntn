import { ByHntn, Logo } from "@hntn/sigmere-ui";

const APP = process.env.NEXT_PUBLIC_APP_URL ?? "https://app.sigmere.com";

/** Phase 0 holding page. The full marketing site and free tracking check arrive in Phase 7. */
export default function Home() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-5">
        <Logo height={28} />
        <a href={`${APP}/login`} className="inline-flex min-h-11 items-center px-2 text-sg-ink-2 underline-offset-4 hover:underline">Sign in</a>
      </header>
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-4 py-16">
        <h1 className="max-w-3xl text-[48px] font-semibold leading-[1.05] tracking-tight sm:text-hero">From ad click to booked job.</h1>
        <p className="mt-6 max-w-xl text-xl text-sg-ink-2">One tag. Accurate numbers. Fixes that pay for themselves.</p>
        <div className="mt-10 flex flex-wrap gap-3">
          <a href={`${APP}/signup`} className="inline-flex min-h-11 items-center rounded-button bg-sg-signal px-5 font-medium text-white hover:bg-sg-signal-deep">Get started</a>
        </div>
        <p className="mt-4 text-sm text-sg-muted">The free tracking check is coming soon.</p>
      </main>
      <footer className="mx-auto w-full max-w-5xl border-t border-sg-line px-4 py-6"><ByHntn /></footer>
    </div>
  );
}
