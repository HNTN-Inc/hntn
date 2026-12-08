import type { Metadata } from "next";
import { TextPage } from "../_page";
import { StartedAt } from "./started";

export const metadata: Metadata = { title: "Contact", description: "Questions about Sigmere, agency plans, support or privacy." };

const APP = process.env.NEXT_PUBLIC_APP_URL ?? "https://app.sigmere.com";
const TOPICS = [
  ["general", "A question about Sigmere"],
  ["agency", "Agency plan (several client sites)"],
  ["support", "Help with my account"],
  ["privacy", "Privacy or my personal information"],
] as const;
const FIELD = "min-h-11 w-full rounded-control border border-[#C9CFC9] bg-sg-surface px-3 text-[17px] text-sg-ink";

export default async function Contact({ searchParams }: { searchParams: Promise<{ topic?: string; sent?: string; error?: string }> }) {
  const sp = await searchParams;
  const topic = TOPICS.some(([k]) => k === sp.topic) ? sp.topic! : "general";
  return (
    <TextPage title="Contact us">
      {sp.sent ? (
        <p role="status" className="rounded-card border border-sg-line bg-sg-surface p-5 text-sg-ink">Thanks, your message is in. We reply within one business day.</p>
      ) : (
        <>
          <p>Questions, agency plans, help or privacy requests. We reply within one business day.</p>
          {sp.error && <p role="alert" className="rounded-control bg-sg-leak-tint px-3 py-2 text-sg-leak-text">{sp.error === "missing" ? "Please add your name, a valid email and a message." : "That didn't go through. Please try again."}</p>}
          <form method="post" action={`${APP}/api/inbound/contact`} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5 text-sg-ink"><span className="font-medium">Your name</span><input name="name" required maxLength={120} autoComplete="name" className={FIELD} /></label>
            <label className="flex flex-col gap-1.5 text-sg-ink"><span className="font-medium">Email</span><input name="email" type="email" required maxLength={200} autoComplete="email" className={FIELD} /></label>
            <label className="flex flex-col gap-1.5 text-sg-ink"><span className="font-medium">Business <span className="font-normal text-sg-muted">(optional)</span></span><input name="company" maxLength={200} autoComplete="organization" className={FIELD} /></label>
            <label className="flex flex-col gap-1.5 text-sg-ink"><span className="font-medium">About</span>
              <select name="topic" defaultValue={topic} className={FIELD}>{TOPICS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
            <label className="flex flex-col gap-1.5 text-sg-ink"><span className="font-medium">Message</span><textarea name="message" required maxLength={4000} rows={6} className={`${FIELD} py-2`} /></label>
            <div aria-hidden="true" className="absolute left-[-9999px] h-px w-px overflow-hidden"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
            <StartedAt />
            <div><button type="submit" className="min-h-11 cursor-pointer rounded-button border-0 bg-sg-signal px-6 text-[17px] font-semibold text-white hover:bg-sg-signal-deep">Send</button></div>
            <p className="text-sm text-sg-muted">We use what you send only to reply. See our <a href="/privacy">Privacy page</a>.</p>
          </form>
        </>
      )}
    </TextPage>
  );
}
