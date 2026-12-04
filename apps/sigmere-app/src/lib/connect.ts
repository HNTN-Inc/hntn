import "server-only";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { CONNECT_SCOPES, parseScopes, redirectAllowed, type Scope } from "@hntn/sigmere/integration";

export interface ConnectRequest {
  integrationId: string; appName: string; ownerName: string; clientId: string;
  redirectUri: string; state: string; scopes: Scope[]; codeChallenge: string | null;
}

/**
 * Checks a "Connect Sigmere" request. A bad client_id or redirect_uri is shown as an error here and never
 * redirected (otherwise the page could bounce people to any address).
 */
export async function readConnectRequest(q: Record<string, string | undefined>): Promise<{ ok: true; req: ConnectRequest } | { ok: false; error: string; redirect?: string }> {
  const clientId = q.client_id ?? "";
  if (!/^sgi_[A-Za-z0-9]{20}$/.test(clientId)) return { ok: false, error: "This link is missing the app's id." };
  const admin = supabaseAdmin();
  const { data: app } = await admin.from("integrations").select("id, name, workspace_id, redirect_uris, scopes, revoked_at").eq("client_id", clientId).maybeSingle();
  if (!app || app.revoked_at) return { ok: false, error: "This app isn't registered with Sigmere (or was removed)." };
  const redirectUri = q.redirect_uri ?? "";
  if (!redirectAllowed(app.redirect_uris as string[], redirectUri)) return { ok: false, error: "This link sends you back to an address the app didn't register. Nothing was shared." };
  const back = (error: string) => { const u = new URL(redirectUri); u.searchParams.set("error", error); if (q.state) u.searchParams.set("state", q.state); return u.toString(); };
  if (q.response_type && q.response_type !== "code") return { ok: false, error: "Unsupported request.", redirect: back("unsupported_response_type") };
  const allowed = (app.scopes as Scope[]).filter((s) => CONNECT_SCOPES.includes(s));
  const scopes = q.scope ? parseScopes(q.scope, allowed) : allowed;
  if (!scopes) return { ok: false, error: "The app asked for access it isn't allowed.", redirect: back("invalid_scope") };
  let codeChallenge: string | null = null;
  if (q.code_challenge) {
    if ((q.code_challenge_method ?? "plain") !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(q.code_challenge)) return { ok: false, error: "Unsupported request.", redirect: back("invalid_request") };
    codeChallenge = q.code_challenge;
  }
  const state = (q.state ?? "").slice(0, 500);
  const { data: owner } = await admin.from("workspaces").select("name").eq("id", app.workspace_id as string).single();
  return { ok: true, req: { integrationId: app.id as string, appName: app.name as string, ownerName: (owner?.name as string) ?? "", clientId, redirectUri, state, scopes, codeChallenge } };
}
