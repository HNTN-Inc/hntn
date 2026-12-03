"use client";
import { useState } from "react";
import { Button, Logo } from "@hntn/sigmere-ui";
import { supabaseBrowser } from "@hntn/core/supabase/browser";

/** Google shows only once the provider is switched on in Supabase (NEXT_PUBLIC_GOOGLE_SIGNIN=on). */
const GOOGLE_ON = process.env.NEXT_PUBLIC_GOOGLE_SIGNIN === "on";

/** Email link (+ Google when enabled). No passwords to store or leak. */
export function AuthForm({ mode, next }: { mode: "login" | "signup"; next?: string }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  const redirectTo = () => {
    const u = new URL("/auth/callback", window.location.origin);
    if (next && next.startsWith("/")) u.searchParams.set("next", next);
    return u.toString();
  };

  async function sendLink(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    setError(null);
    const { error } = await supabaseBrowser().auth.signInWithOtp({
      email,
      options: { emailRedirectTo: redirectTo(), shouldCreateUser: mode === "signup" },
    });
    if (error) {
      setState("error");
      const closed = /signups? not allowed|not found/i.test(error.message);
      setError(
        closed && mode === "login" ? "We couldn’t find an account for that email. Create one instead?"
        : closed ? "New sign-ups are invite-only right now. Ask your Sigmere contact for an invite."
        : /rate limit/i.test(error.message) ? "Too many links sent. Wait a few minutes, then try again."
        : "We couldn’t send the link. Check the email and try again.",
      );
    } else setState("sent");
  }

  async function google() {
    await supabaseBrowser().auth.signInWithOAuth({ provider: "google", options: { redirectTo: redirectTo() } });
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-12">
      <Logo height={32} />
      <h1 className="mt-10 text-[40px] font-semibold leading-tight">{mode === "signup" ? "Create your account" : "Sign in"}</h1>
      <p className="mt-2 text-sg-ink-2">
        {mode === "signup" ? "One tag. Accurate numbers. Fixes that pay for themselves." : "We’ll email you a sign-in link."}
      </p>

      {state === "sent" ? (
        <div role="status" className="mt-8 rounded-card border border-sg-line bg-sg-surface p-5">
          <p className="font-medium">Check your email.</p>
          <p className="mt-1 text-sg-ink-2">We sent a link to {email}. It works once and expires in an hour.</p>
        </div>
      ) : (
        <form onSubmit={sendLink} className="mt-8 flex flex-col gap-3">
          <label htmlFor="email" className="text-sm font-medium">Work email</label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="min-h-11 rounded-control border border-sg-line bg-sg-surface px-3 text-base focus-visible:outline-sg-signal"
          />
          <Button type="submit" variant="primary" disabled={state === "sending"}>
            {state === "sending" ? "Sending…" : "Email me a link"}
          </Button>
          {error && <p role="alert" className="text-sm text-sg-danger">{error}</p>}
          {GOOGLE_ON && (
            <>
              <div className="my-2 flex items-center gap-3 text-sm text-sg-muted"><span className="h-px flex-1 bg-sg-line" />or<span className="h-px flex-1 bg-sg-line" /></div>
              <Button type="button" onClick={google}>Continue with Google</Button>
            </>
          )}
        </form>
      )}

      <p className="mt-8 text-sm text-sg-ink-2">
        {mode === "signup" ? <>Already have an account? <a className="text-sg-signal underline" href="/login">Sign in</a></> : <>New to Sigmere? <a className="text-sg-signal underline" href="/signup">Create an account</a></>}
      </p>
      <p className="mt-12 text-xs text-sg-muted">by HNTN · HNTN Inc., Oakville, ON</p>
    </main>
  );
}
