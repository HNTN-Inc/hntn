import { Button, Card, Logo } from "@hntn/sigmere-ui";
import { SCOPES } from "@hntn/sigmere/integration";
import { supabaseServer } from "@hntn/core/supabase/server";
import { readConnectRequest } from "@/lib/connect";
import { decide } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Connect an app · Sigmere" };

/** "Connect Sigmere": a business lets an app (e.g. its agency's) read its Sigmere data and send outcomes back. */
export default async function ConnectPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const r = await readConnectRequest(q);
  const db = await supabaseServer();
  const { data: ws } = await db.from("workspaces").select("id, name, kind").order("created_at");
  const admins = (await Promise.all((ws ?? []).map(async (w) => ((await db.rpc("can_admin", { ws: w.id })).data ? w : null)))).filter((w) => w !== null);
  const clean = Object.fromEntries(Object.entries(q).filter(([k, v]) => v != null && k !== "denied")) as Record<string, string>;

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-6 px-4 py-10">
      <Logo height={26} />
      {!r.ok ? (
        <Card title="This connection link doesn't work">
          <p className="text-sm text-sg-ink-2">{r.error}</p>
          <p className="mt-2 text-sm text-sg-muted">Ask whoever sent you the link to check their app's settings in Sigmere.</p>
        </Card>
      ) : (
        <Card>
          <h1 className="font-display text-2xl font-semibold">{r.req.appName} wants to connect to Sigmere</h1>
          {r.req.ownerName && r.req.ownerName !== r.req.appName && <p className="mt-1 text-sm text-sg-muted">App registered by {r.req.ownerName}</p>}
          <p className="mt-4 text-sm font-medium">It will be able to:</p>
          <ul className="mt-2 list-disc pl-5 text-sm text-sg-ink-2">
            {r.req.scopes.map((s) => <li key={s}>{SCOPES[s]}</li>)}
          </ul>
          <p className="mt-3 text-sm text-sg-muted">It can't see passwords, card details or anyone's contact details, and it can't change your ads or website. You can disconnect it any time in Settings → Developers.</p>
          {q.denied && <p role="alert" className="mt-3 text-sm text-sg-danger">You need to be an owner or admin of the workspace you pick.</p>}
          {admins.length === 0 ? (
            <p className="mt-4 text-sm text-sg-danger">You aren't an owner or admin of any Sigmere workspace, so there's nothing to connect.</p>
          ) : (
            <form action={decide.bind(null, clean)} className="mt-4 flex flex-col gap-3">
              <label htmlFor="ws" className="text-sm font-medium">Which workspace?</label>
              <select id="ws" name="workspace" className="min-h-11 rounded-control border border-sg-line bg-sg-surface px-3">
                {admins.map((w) => <option key={w.id} value={w.id}>{w.name}{w.kind === "agency" ? " (agency, includes its clients)" : ""}</option>)}
              </select>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" name="decision" value="allow">Allow</Button>
                <Button variant="secondary" name="decision" value="deny">Cancel</Button>
              </div>
              <p className="text-xs text-sg-muted">You'll go back to {new URL(r.req.redirectUri).host}.</p>
            </form>
          )}
        </Card>
      )}
    </main>
  );
}
