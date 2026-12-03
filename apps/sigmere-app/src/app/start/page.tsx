import { Logo } from "@hntn/sigmere-ui";
import { StartForm } from "./StartForm";

export const metadata = { title: "Get started" };

/** Step 1 of 3. Steps 2 (We read your business) and 3 (Connect) arrive in Phase 2. */
export default function Start() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-12">
      <Logo height={28} />
      <p className="mt-10 text-sm text-sg-muted">Step 1 of 3 · Website</p>
      <h1 className="mt-1 text-[40px] font-semibold leading-tight">Which website should we measure?</h1>
      <p className="mt-2 text-sg-ink-2">You’ll get one line of code to add. We read the rest of your business from your site.</p>
      <StartForm />
    </main>
  );
}
