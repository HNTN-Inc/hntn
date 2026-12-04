"use server";
import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { supabaseServer } from "@hntn/core/supabase/server";
import { EVENTS, newToken, newWebhookSecret, parseScopes, validRedirectUri, validWebhookUrl, type Scope } from "@hntn/sigmere/integration";
import { deliverOne } from "@/lib/webhooks";

export type Result = { ok: boolean; message: string; secret?: string; extra?: string } | null;

/** Everything here needs an owner/admin of the workspace (checked as the signed-in user). */
async function guard(ws: string) {
  if (!/^[0-9a-f-]{36}$/.test(ws)) return null;
  const db = await supabaseServer();
  const [{ data: ok }, { data: { user } }] = await Promise.all([db.rpc("can_admin", { ws }), db.auth.getUser()]);
  if (!ok || !user) return null;
  const admin = supabaseAdmin();
  const { data: w } = await admin.from("workspaces").select("id, kind").eq("id", ws).single();
  return { admin, user, kind: w?.kind as "business" | "agency" };
}
const denied = { ok: false, message: "Only a workspace owner or admin can do this." };
const done = (ws: string, r: NonNullable<Result>): Result => (revalidatePath(`/developers/${ws}`), r);

export async function createKey(ws: string, _: Result, form: FormData): Promise<Result> {
  const g = await guard(ws);
  if (!g) return denied;
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  if (!name) return { ok: false, message: "Give the key a name, like “Hinton HQ”." };
  const allowed: Scope[] = g.kind === "agency" ? ["read", "write:outcomes", "write:clients"] : ["read", "write:outcomes"];
  const scopes = parseScopes(form.getAll("scope").map(String), allowed);
  if (!scopes) return { ok: false, message: "Pick at least one permission." };
  const t = await newToken("key");
  const { error } = await g.admin.from("api_tokens").insert({ workspace_id: ws, kind: "key", name, prefix: t.prefix, token_sha256: t.hash, scopes, created_by: g.user.id });
  if (error) return { ok: false, message: "Couldn't create the key." };
  return done(ws, { ok: true, message: "Copy this key now. Sigmere keeps only a fingerprint of it and can't show it again.", secret: t.token });
}

export async function revokeToken(ws: string, id: string): Promise<Result> {
  const g = await guard(ws);
  if (!g) return denied;
  await g.admin.from("api_tokens").update({ revoked_at: new Date().toISOString() }).eq("id", id).eq("workspace_id", ws).is("revoked_at", null);
  return done(ws, { ok: true, message: "Revoked. It stops working right away." });
}

export async function addWebhook(ws: string, _: Result, form: FormData): Promise<Result> {
  const g = await guard(ws);
  if (!g) return denied;
  const u = validWebhookUrl(String(form.get("url") ?? ""));
  if (!u.ok) return { ok: false, message: u.reason };
  const events = form.getAll("event").map(String).filter((e) => e in EVENTS);
  if (!events.length) return { ok: false, message: "Pick at least one event." };
  const app = String(form.get("app") ?? "");
  let integration_id: string | null = null;
  if (app) {
    const { data } = await g.admin.from("integrations").select("id").eq("id", app).eq("workspace_id", ws).is("revoked_at", null).maybeSingle();
    if (!data) return { ok: false, message: "That app isn't one of this workspace's." };
    integration_id = data.id as string;
  }
  const { data: ep, error } = await g.admin.from("webhook_endpoints").insert({ workspace_id: ws, integration_id, url: u.url, events, description: String(form.get("description") ?? "").slice(0, 120) || null, created_by: g.user.id }).select("id").single();
  if (error || !ep) return { ok: false, message: "Couldn't add the webhook." };
  const secret = newWebhookSecret();
  await g.admin.rpc("store_webhook_secret", { p_endpoint: ep.id, p_secret: secret });
  return done(ws, { ok: true, message: "Added. Use this signing secret to check each delivery came from Sigmere. It isn't shown again (you can rotate it).", secret });
}

async function ownEndpoint(g: NonNullable<Awaited<ReturnType<typeof guard>>>, ws: string, id: string) {
  const { data } = await g.admin.from("webhook_endpoints").select("id, url, enabled, failing_since").eq("id", id).eq("workspace_id", ws).maybeSingle();
  return data as { id: string; url: string; enabled: boolean; failing_since: string | null } | null;
}

export async function setWebhookOn(ws: string, id: string, on: boolean): Promise<Result> {
  const g = await guard(ws);
  if (!g || !(await ownEndpoint(g, ws, id))) return denied;
  await g.admin.from("webhook_endpoints").update(on ? { enabled: true, failing_since: null, disabled_reason: null } : { enabled: false, disabled_reason: "Switched off by hand." }).eq("id", id);
  return done(ws, { ok: true, message: on ? "Switched on. New events will be sent." : "Switched off. Nothing is sent until you switch it back on." });
}

export async function deleteWebhook(ws: string, id: string): Promise<Result> {
  const g = await guard(ws);
  if (!g || !(await ownEndpoint(g, ws, id))) return denied;
  await g.admin.from("webhook_endpoints").delete().eq("id", id);
  await g.admin.rpc("drop_webhook_secret", { p_endpoint: id });
  return done(ws, { ok: true, message: "Deleted." });
}

export async function rotateSecret(ws: string, id: string): Promise<Result> {
  const g = await guard(ws);
  if (!g || !(await ownEndpoint(g, ws, id))) return denied;
  const secret = newWebhookSecret();
  await g.admin.rpc("store_webhook_secret", { p_endpoint: id, p_secret: secret });
  return done(ws, { ok: true, message: "New signing secret. The old one stops working now.", secret });
}

/** Sends a "ping" right away and reports what the receiver answered. */
export async function testWebhook(ws: string, id: string): Promise<Result> {
  const g = await guard(ws);
  const ep = g && (await ownEndpoint(g, ws, id));
  if (!g || !ep) return denied;
  const payload = { type: "ping", created_at: new Date().toISOString(), workspace_id: ws, site_id: null, data: { message: "Test from Sigmere. If you can read this, your endpoint works." } };
  const { data: d } = await g.admin.from("webhook_deliveries").insert({ endpoint_id: id, event: "ping", payload, next_attempt_at: new Date(Date.now() + 3600_000).toISOString() }).select("id, endpoint_id, event, payload, attempts, created_at").single();
  if (!d) return { ok: false, message: "Couldn't queue the test." };
  const r = await deliverOne(g.admin, d as never, { ...ep, enabled: true });
  const { data: after } = await g.admin.from("webhook_deliveries").select("last_code, last_error").eq("id", d.id).single();
  if (r !== "sent") await g.admin.from("webhook_deliveries").update({ status: "failed" }).eq("id", d.id); // tests aren't retried
  return done(ws, r === "sent" ? { ok: true, message: `Delivered (${after?.last_code}).` } : { ok: false, message: `Not delivered: ${after?.last_error ?? "no answer"}.` });
}

export async function registerApp(ws: string, _: Result, form: FormData): Promise<Result> {
  const g = await guard(ws);
  if (!g) return denied;
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  if (!name) return { ok: false, message: "Name the app the way businesses will see it, like “Hinton Ad”." };
  const uris = String(form.get("redirect_uris") ?? "").split(/\s+/).map((s) => s.trim()).filter(Boolean);
  if (!uris.length || uris.length > 5) return { ok: false, message: "Add one to five redirect addresses." };
  const bad = uris.find((u) => !validRedirectUri(u));
  if (bad) return { ok: false, message: `${bad} isn't allowed. Use https (http only for localhost), without #.` };
  const client = await newToken("client"), secret = await newToken("secret");
  const { error } = await g.admin.from("integrations").insert({ workspace_id: ws, name, client_id: client.token, client_secret_sha256: secret.hash, redirect_uris: uris, created_by: g.user.id });
  if (error) return { ok: false, message: "Couldn't register the app." };
  return done(ws, { ok: true, message: `Registered. Client id: ${client.token}. Copy the client secret now; it isn't shown again.`, secret: secret.token, extra: client.token });
}

export async function removeApp(ws: string, id: string): Promise<Result> {
  const g = await guard(ws);
  if (!g) return denied;
  await g.admin.from("integrations").update({ revoked_at: new Date().toISOString() }).eq("id", id).eq("workspace_id", ws).is("revoked_at", null);
  await g.admin.from("api_tokens").update({ revoked_at: new Date().toISOString() }).eq("integration_id", id).is("revoked_at", null);
  return done(ws, { ok: true, message: "Removed. Every business connection to it stopped working." });
}
