import { notFound } from "next/navigation";
import { Card } from "@hntn/sigmere-ui";
import { supabaseServer } from "@hntn/core/supabase/server";
import type { WhiteLabel } from "@hntn/sigmere/integration";
import { PlainShell } from "@/components/PlainShell";
import { WhiteLabelForm } from "../../client";

export const dynamic = "force-dynamic";
export const metadata = { title: "White-label · Sigmere" };

export default async function WhiteLabelPage({ params }: { params: Promise<{ agency: string }> }) {
  const { agency } = await params;
  if (!/^[0-9a-f-]{36}$/.test(agency)) notFound();
  const db = await supabaseServer();
  const [{ data: ag }, { data: admin }] = await Promise.all([db.from("workspaces").select("id, name, kind, white_label").eq("id", agency).maybeSingle(), db.rpc("can_admin", { ws: agency })]);
  if (!ag || ag.kind !== "agency") notFound();
  const wl = (ag.white_label ?? {}) as Partial<WhiteLabel>;
  return (
    <PlainShell back={`/agency/${agency}`} title="White-label" sub={ag.name as string}>
      <Card>
        <p className="mb-4 text-sm text-sg-ink-2">Your clients can see your agency's names and logo instead of Sigmere's. Your own team sees it too. It's off until you tick the box and save.</p>
        {admin ? (
          <WhiteLabelForm agency={agency} v={{
            enabled: !!wl.enabled, name: wl.name ?? (ag.name as string), tag: wl.product_names?.tag ?? "", ai: wl.product_names?.ai ?? "", app: wl.product_names?.app ?? "",
            logo_url: wl.logo_url ?? "", accent: wl.colors?.accent ?? "", tag_domain: wl.tag_domain ?? "", verified: !!wl.tag_domain_verified,
          }} />
        ) : <p className="text-sm text-sg-muted">Only the agency's owners and admins can change this.</p>}
      </Card>
    </PlainShell>
  );
}
