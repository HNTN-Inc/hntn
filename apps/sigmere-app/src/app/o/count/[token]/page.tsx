import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { sha256Hex } from "@hntn/sigmere";
import { CountForm } from "./client";

export const dynamic = "force-dynamic";
export const metadata = { title: "Quick question", robots: { index: false } };

/** Weekly owner count. Opening the link changes nothing (mail scanners open links); saving needs the button. */
export default async function CountPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ a?: string }> }) {
  const { token } = await params;
  const { a } = await searchParams;
  const admin = supabaseAdmin();
  const { data: row } = token.length >= 20 ? await admin.from("owner_counts").select("week_start, sigmere_count, said, answered_at, sites(domain)").eq("token_sha256", await sha256Hex(token)).maybeSingle() : { data: null };
  const site = row?.sites as unknown as { domain: string } | null;
  const week = row ? new Date(`${row.week_start}T12:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" }) : "";
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4 py-10">
      {!row || !site ? (
        <p className="text-lg">This link has expired.</p>
      ) : (
        <>
          <h1 className="font-display text-[28px] font-semibold leading-tight">Sigmere counted {row.sigmere_count} lead{row.sigmere_count === 1 ? "" : "s"} the week of {week}. Right?</h1>
          <p className="text-sg-ink-2">{site.domain} · forms, calls from the site and bookings</p>
          {row.answered_at ? <p className="text-lg">Already answered: {row.said}. Thanks!</p> : <CountForm token={token} counted={row.sigmere_count as number} preset={a} />}
        </>
      )}
    </main>
  );
}
