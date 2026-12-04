import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { authUrl, googleAdsEnv } from "@hntn/sigmere/google-ads";
import { supabaseServer } from "@hntn/core/supabase/server";
import { siteDetail } from "@/lib/site-detail";

export const dynamic = "force-dynamic";

/** Starts Google sign-in for Google Ads (scope: adwords, offline). Only workspace owners/admins. */
export async function GET(req: NextRequest) {
  const siteId = req.nextUrl.searchParams.get("site") ?? "";
  const site = await siteDetail(siteId);
  if (!site) return NextResponse.redirect(new URL("/", req.url));
  const back = new URL(`/${siteId}/connections`, req.url);
  const db = await supabaseServer();
  const { data: admin } = await db.rpc("can_admin", { ws: site.workspace_id });
  if (!admin) return NextResponse.redirect(withMsg(back, "Only the workspace owner or an admin can connect Google Ads."));
  const { env, missing } = googleAdsEnv();
  if (!env) return NextResponse.redirect(withMsg(back, `Google Ads isn't set up on Sigmere yet (missing ${missing.join(", ")}).`));
  const state = `${siteId}.${crypto.randomUUID()}`;
  (await cookies()).set("sg_gads_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/google-ads", maxAge: 600 });
  return NextResponse.redirect(authUrl(env, new URL("/api/google-ads/callback", req.url).toString(), state));
}

const withMsg = (u: URL, m: string) => (u.searchParams.set("msg", m), u);
