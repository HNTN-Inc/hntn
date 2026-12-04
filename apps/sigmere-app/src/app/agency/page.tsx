import Link from "next/link";
import { redirect } from "next/navigation";
import { Card } from "@hntn/sigmere-ui";
import { supabaseServer } from "@hntn/core/supabase/server";
import { PlainShell } from "@/components/PlainShell";
import { CreateAgency } from "./client";

export const dynamic = "force-dynamic";
export const metadata = { title: "Agency · Sigmere" };

/** The agency entry point: one agency → straight in; none → make one. */
export default async function AgencyHome() {
  const db = await supabaseServer();
  const { data } = await db.from("workspaces").select("id, name").eq("kind", "agency").order("created_at");
  const agencies = data ?? [];
  if (agencies.length === 1) redirect(`/agency/${agencies[0]!.id}`);
  return (
    <PlainShell back="/" title="Agency" sub="Run several clients from one place">
      {agencies.length > 1 && (
        <Card title="Your agencies" className="mb-4">
          <ul className="flex flex-col">{agencies.map((a) => <li key={a.id}><Link href={`/agency/${a.id}`} className="inline-flex min-h-11 items-center font-medium text-sg-signal-deep underline underline-offset-4">{a.name}</Link></li>)}</ul>
        </Card>
      )}
      <Card title="Create an agency workspace" className="max-w-lg">
        <p className="mb-3 text-sm text-sg-ink-2">An agency workspace holds your clients. Your team sees every client; each client sees only their own data. You can add your brand (white-label) and connect your own tools with an API key.</p>
        <CreateAgency />
      </Card>
    </PlainShell>
  );
}
