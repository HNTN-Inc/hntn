import { NextResponse } from "next/server";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { logError } from "@hntn/core/log";
import { hashToken, newToken, pkceChallenge } from "@hntn/sigmere/integration";

export const dynamic = "force-dynamic";

const oauthError = (status: number, error: string, description: string) =>
  NextResponse.json({ error, error_description: description }, { status, headers: { "cache-control": "no-store" } });

/**
 * Connect step 2 (OAuth 2.0 authorization code): the app trades the code for an access token.
 * Accepts form-encoded or JSON. The token doesn't expire; it stops working when the business disconnects
 * the app, the app revokes it, or the app is deleted.
 */
export async function POST(req: Request) {
  try {
    const type = req.headers.get("content-type") ?? "";
    const raw = await req.text();
    if (raw.length > 5000) return oauthError(400, "invalid_request", "Body too large.");
    let b: Record<string, string>;
    if (type.includes("application/json")) { try { b = JSON.parse(raw); } catch { return oauthError(400, "invalid_request", "Body isn't JSON."); } }
    else b = Object.fromEntries(new URLSearchParams(raw));
    // client_secret_basic is fine too
    const basic = /^Basic\s+(.+)$/.exec(req.headers.get("authorization") ?? "");
    if (basic) { const [id, secret] = atob(basic[1]!).split(":"); b.client_id ??= decodeURIComponent(id ?? ""); b.client_secret ??= decodeURIComponent(secret ?? ""); }
    if (b.grant_type !== "authorization_code") return oauthError(400, "unsupported_grant_type", "Only authorization_code is supported.");
    for (const k of ["code", "client_id", "client_secret", "redirect_uri"]) if (typeof b[k] !== "string" || !b[k]) return oauthError(400, "invalid_request", `${k} is required.`);
    const t = await newToken("connect");
    const admin = supabaseAdmin();
    const { data, error } = await admin.rpc("redeem_connect_code", {
      p_code_hash: await hashToken(b.code!), p_client_id: b.client_id, p_secret_hash: await hashToken(b.client_secret!), p_redirect: b.redirect_uri,
      p_token_hash: t.hash, p_prefix: t.prefix, p_verifier_hash: b.code_verifier ? await pkceChallenge(b.code_verifier) : null,
    });
    if (error) {
      if (error.message.includes("invalid_client")) return oauthError(401, "invalid_client", "Unknown app or wrong secret.");
      if (error.message.includes("invalid_grant")) return oauthError(400, "invalid_grant", "The code is wrong, used, expired, or for a different redirect_uri.");
      throw error;
    }
    const row = (data as { workspace_id: string; scopes: string[] }[])[0]!;
    return NextResponse.json({ access_token: t.token, token_type: "Bearer", scope: row.scopes.join(" "), workspace_id: row.workspace_id }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    await logError(e, { app: "sigmere-app", route: "/api/v1/oauth/token" });
    return oauthError(500, "server_error", "Something went wrong on our side.");
  }
}
