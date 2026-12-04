"use server";
import { redirect } from "next/navigation";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { supabaseServer } from "@hntn/core/supabase/server";
import { newToken } from "@hntn/sigmere/integration";
import { readConnectRequest } from "@/lib/connect";

/** Allow: re-checks the request and the person's admin rights, makes a one-time code (10 min), sends them back. */
export async function decide(q: Record<string, string>, form: FormData) {
  const r = await readConnectRequest(q);
  if (!r.ok) redirect(r.redirect ?? "/");
  const back = new URL(r.req.redirectUri);
  if (r.req.state) back.searchParams.set("state", r.req.state);
  if (form.get("decision") !== "allow") {
    back.searchParams.set("error", "access_denied");
    redirect(back.toString());
  }
  const ws = String(form.get("workspace") ?? "");
  const db = await supabaseServer();
  const [{ data: ok }, { data: { user } }] = await Promise.all([db.rpc("can_admin", { ws }), db.auth.getUser()]);
  if (!ok || !user) redirect(`/connect?${new URLSearchParams(q)}&denied=1`);
  const code = await newToken("code");
  const { error } = await supabaseAdmin().from("connect_codes").insert({
    code_sha256: code.hash, integration_id: r.req.integrationId, workspace_id: ws, scopes: r.req.scopes,
    redirect_uri: r.req.redirectUri, code_challenge: r.req.codeChallenge, user_id: user.id, expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
  });
  if (error) throw error;
  back.searchParams.set("code", code.token);
  redirect(back.toString());
}
