import "server-only";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { logError } from "@hntn/core/log";
import { bearerToken, brandFor, hashToken, hasScope, snippetHost, type Scope, type WhiteLabel } from "@hntn/sigmere/integration";
import type { SupabaseClient } from "@/lib/loop/types";

/** Public API v1 plumbing: token check, scope check, reach (which workspaces a token may touch), errors. */
export const API_LIMIT_PER_MINUTE = 600;

export interface ApiContext {
  admin: SupabaseClient;
  tokenId: string;
  prefix: string;
  workspaceId: string;
  kind: "key" | "connect";
  scopes: string[];
  integrationId: string | null;
  reach: string[];
}

const NO_STORE = { "cache-control": "no-store" };

export function apiError(status: number, code: string, message: string, headers: Record<string, string> = {}) {
  return NextResponse.json({ error: { code, message } }, { status, headers: { ...NO_STORE, ...headers } });
}
export function apiJson(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: NO_STORE });
}

/** Every v1 handler starts here. Returns the context, or the error response to send. */
export async function apiAuth(req: Request, need: Scope): Promise<{ ctx: ApiContext } | { res: NextResponse }> {
  const token = bearerToken(req.headers.get("authorization"));
  if (!token) return { res: apiError(401, "unauthorized", "Send your API key as: Authorization: Bearer sgk_…", { "www-authenticate": "Bearer" }) };
  const admin = supabaseAdmin();
  const { data, error } = await admin.rpc("api_auth", { p_hash: await hashToken(token), p_limit: API_LIMIT_PER_MINUTE });
  if (error) {
    await logError(error, { app: "sigmere-app", route: "/api/v1 auth" });
    return { res: apiError(500, "server_error", "Something went wrong on our side. Try again shortly.") };
  }
  const row = (data as { token_id: string; workspace_id: string; kind: "key" | "connect"; scopes: string[]; integration_id: string | null; prefix: string; allowed: boolean }[] | null)?.[0];
  if (!row) return { res: apiError(401, "unauthorized", "That key isn't valid or was revoked.", { "www-authenticate": "Bearer" }) };
  if (!row.allowed) return { res: apiError(429, "rate_limited", `Over ${API_LIMIT_PER_MINUTE} requests this minute. Slow down and retry.`, { "retry-after": "60" }) };
  if (!hasScope(row.scopes, need)) return { res: apiError(403, "missing_scope", `This key doesn't have the ${need} scope.`) };
  const { data: reach } = await admin.rpc("api_workspaces", { p_ws: row.workspace_id });
  return {
    ctx: {
      admin, tokenId: row.token_id, prefix: row.prefix, workspaceId: row.workspace_id, kind: row.kind, scopes: row.scopes,
      integrationId: row.integration_id, reach: ((reach as string[] | null) ?? [row.workspace_id]).map(String),
    },
  };
}

export interface ApiSite {
  id: string; workspace_id: string; domain: string; site_key: string; status: string; last_heartbeat_at: string | null;
  accuracy_state: string; accuracy_degraded_since: string | null; timezone: string; currency: string; created_at: string;
}
const SITE_COLS = "id, workspace_id, domain, site_key, status, last_heartbeat_at, accuracy_state, accuracy_degraded_since, timezone, currency, created_at";

/** A site the token may touch, or null (404, never 403, so ids can't be probed). */
export async function siteInReach(ctx: ApiContext, siteId: string): Promise<ApiSite | null> {
  if (!/^[0-9a-f-]{36}$/.test(siteId)) return null;
  const { data } = await ctx.admin.from("sites").select(SITE_COLS).eq("id", siteId).in("workspace_id", ctx.reach).maybeSingle();
  return (data as ApiSite | null) ?? null;
}

export async function sitesInReach(ctx: ApiContext, workspaceId?: string | null): Promise<ApiSite[]> {
  const ws = workspaceId ? ctx.reach.filter((w) => w === workspaceId) : ctx.reach;
  if (!ws.length) return [];
  const { data } = await ctx.admin.from("sites").select(SITE_COLS).in("workspace_id", ws).order("created_at");
  return (data as ApiSite[] | null) ?? [];
}

/** The agency white-label for each workspace (for the tag snippet host); cached per request. */
export async function brandsFor(admin: SupabaseClient, workspaceIds: string[]): Promise<Map<string, WhiteLabel>> {
  const out = new Map<string, WhiteLabel>();
  if (!workspaceIds.length) return out;
  const { data } = await admin.from("workspaces").select("id, parent_workspace_id").in("id", workspaceIds);
  const parents = [...new Set((data ?? []).map((w) => w.parent_workspace_id as string | null).filter((x): x is string => !!x))];
  const { data: ag } = parents.length ? await admin.from("workspaces").select("id, white_label").in("id", parents) : { data: [] };
  const wl = new Map((ag ?? []).map((a) => [a.id as string, a.white_label as Partial<WhiteLabel>]));
  for (const w of data ?? []) out.set(w.id as string, brandFor(w.parent_workspace_id ? wl.get(w.parent_workspace_id as string) : null));
  return out;
}

const TAG_HOST = () => process.env.NEXT_PUBLIC_TAG_URL ?? "https://tag.sigmere.com";

export function publicSite(s: ApiSite, brand?: WhiteLabel) {
  const host = brand ? snippetHost(brand, TAG_HOST()) : TAG_HOST();
  return {
    id: s.id, workspace_id: s.workspace_id, domain: s.domain, created_at: s.created_at, timezone: s.timezone, currency: s.currency,
    tag: { status: s.status, last_seen_at: s.last_heartbeat_at, snippet: `<script async src="${host}/s/${s.site_key}.js"></script>` },
    accuracy: { state: s.accuracy_state, degraded_since: s.accuracy_degraded_since },
  };
}

/** Wraps a handler so an unexpected error is logged and answered as JSON, never a stack trace. */
export function handler<A extends unknown[]>(route: string, fn: (...a: A) => Promise<Response>) {
  return async (...a: A): Promise<Response> => {
    try { return await fn(...a); }
    catch (e) {
      await logError(e, { app: "sigmere-app", route });
      return apiError(500, "server_error", "Something went wrong on our side. Try again shortly.");
    }
  };
}

export async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  if (text.length > 20_000) return null;
  try { return JSON.parse(text); } catch { return null; }
}
