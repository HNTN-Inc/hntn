import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { GA4_SCOPE, ga4Env, ga4ExchangeCode } from "@hntn/sigmere/ga4";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { supabaseServer } from "@hntn/core/supabase/server";
import { siteDetail } from "@/lib/site-detail";

export const dynamic = "force-dynamic";

/**
 * Google sends the person back here. The refresh token goes to Vault (never the database row or the browser).
 * The connection then waits for the person to pick a property and the booking event. Read-only.
 */
export async function GET(req: NextRequest) {
  const jar = await cookies();
  const expected = jar.get("sg_ga4_state")?.value;
  jar.delete({ name: "sg_ga4_state", path: "/api/google-analytics" });
  const state = req.nextUrl.searchParams.get("state") ?? "";
  const siteId = state.split(".")[0] ?? "";
  if (!expected || expected !== state) return NextResponse.redirect(new URL("/", req.url));
  const back = new URL(`/${siteId}/connections`, req.url);
  const fail = (m: string) => (back.searchParams.set("msg", m), NextResponse.redirect(back));
  if (req.nextUrl.searchParams.get("error")) return fail("Google sign-in was cancelled. Nothing was connected.");

  const site = await siteDetail(siteId);
  if (!site) return NextResponse.redirect(new URL("/", req.url));
  const db = await supabaseServer();
  const { data: canAdmin } = await db.rpc("can_admin", { ws: site.workspace_id });
  const { data: { user } } = await db.auth.getUser();
  if (!canAdmin || !user) return fail("Only the workspace owner or an admin can connect Google Analytics.");
  const { env } = ga4Env();
  if (!env) return fail("Google sign-in isn't set up on Sigmere yet.");

  let tok;
  try {
    tok = await ga4ExchangeCode(env, req.nextUrl.searchParams.get("code") ?? "", new URL("/api/google-analytics/callback", req.url).toString());
  } catch {
    return fail("Google didn't accept the sign-in. Try again.");
  }
  if (!tok.refresh_token) return fail("Google didn't give lasting access. Remove Sigmere at myaccount.google.com/permissions, then connect again.");
  if (tok.scope && !tok.scope.split(" ").includes(GA4_SCOPE)) return fail("Analytics access wasn't ticked. Connect again and allow it.");

  const admin = supabaseAdmin();
  const { data: conn, error } = await admin.from("connections").upsert(
    { workspace_id: site.workspace_id, site_id: site.id, provider: "google_analytics", status: "choose_account", scopes: [GA4_SCOPE], connected_by: user.id, last_error: null, config: {} },
    { onConflict: "site_id,provider" },
  ).select("id").single();
  if (error || !conn) return fail("Couldn't save the connection.");
  await admin.rpc("store_connection_secret", { p_connection: conn.id, p_secret: tok.refresh_token });
  await admin.from("changes").insert({ site_id: site.id, actor: "user", approved_by: user.id, kind: "connection", summary: "Connected Google Analytics (read-only, to count confirmed bookings).", after: { provider: "google_analytics" } });
  return NextResponse.redirect(back);
}
