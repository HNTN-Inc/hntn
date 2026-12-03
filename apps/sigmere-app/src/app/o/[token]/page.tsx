import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { sha256Hex } from "@hntn/sigmere";
import { AnswerForm } from "./client";

export const dynamic = "force-dynamic";
export const metadata = { title: "Quick question", robots: { index: false } };

/**
 * Landing page for the one-tap email. Opening the link changes nothing (mail scanners open links);
 * the answer is saved only when the owner presses the button (POST).
 */
export default async function AskPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ a?: string }> }) {
  const { token } = await params;
  const { a } = await searchParams;
  const admin = supabaseAdmin();
  const { data: ask } = token.length >= 20 ? await admin.from("outcome_asks").select("answered_at, answer, leads(ts, kind, fields_safe), sites(domain, timezone)").eq("token_sha256", await sha256Hex(token)).maybeSingle() : { data: null };
  const lead = ask?.leads as unknown as { ts: string; kind: string; fields_safe: Record<string, string> } | null;
  const site = ask?.sites as unknown as { domain: string; timezone: string } | null;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4 py-10">
      {!ask || !lead || !site ? (
        <p className="text-lg">This link has expired. Use the latest email, or open the lead in Sigmere.</p>
      ) : (
        <>
          <h1 className="font-display text-[28px] font-semibold leading-tight">
            What happened with {lead.fields_safe?.name?.split(/\s+/)[0] ?? "this lead"}?
          </h1>
          <p className="text-sg-ink-2">
            {site.domain} · {new Date(lead.ts).toLocaleString("en-CA", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: site.timezone })}
          </p>
          {ask.answered_at ? <p className="text-lg">Already answered: {ask.answer === "not_a_fit" ? "not a fit" : ask.answer}. Thanks!</p> : <AnswerForm token={token} preset={a} />}
        </>
      )}
    </main>
  );
}
