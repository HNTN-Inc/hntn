import "server-only";
import { deliveryVerdict, DISABLE_AFTER_HOURS, nextAttempt, webhookHeaders } from "@hntn/sigmere/integration";
import type { SupabaseClient } from "@/lib/loop/types";

interface Delivery { id: string; endpoint_id: string; event: string; payload: Record<string, unknown>; attempts: number; created_at: string }
interface Endpoint { id: string; url: string; enabled: boolean; failing_since: string | null }

/** POST one delivery. Never follows redirects (a webhook can't be bounced to an internal address). */
async function post(url: string, secret: string, d: Delivery): Promise<{ code: number | null; error: string | null }> {
  const body = JSON.stringify({ id: d.id, ...d.payload });
  try {
    const res = await fetch(url, { method: "POST", headers: await webhookHeaders(secret, d.id, body), body, redirect: "manual", signal: AbortSignal.timeout(10_000) });
    return { code: res.status, error: res.ok ? null : `HTTP ${res.status}` };
  } catch (e) {
    const err = e as Error;
    return { code: null, error: err.name === "TimeoutError" ? "No answer within 10 seconds" : (err.message || "Couldn't connect").slice(0, 200) };
  }
}

/** Send one delivery and record the result; returns what happened. */
export async function deliverOne(admin: SupabaseClient, d: Delivery, ep: Endpoint, now = new Date()) {
  const { data: secret } = await admin.rpc("read_webhook_secret", { p_endpoint: ep.id });
  if (!secret) {
    await admin.from("webhook_deliveries").update({ status: "failed", last_error: "Signing secret missing; rotate the secret", attempts: d.attempts + 1 }).eq("id", d.id);
    return "failed" as const;
  }
  const r = await post(ep.url, secret as string, d);
  const verdict = deliveryVerdict(r.code);
  const attempts = d.attempts + 1;
  if (verdict === "sent") {
    await admin.from("webhook_deliveries").update({ status: "sent", sent_at: now.toISOString(), attempts, last_code: r.code, last_error: null }).eq("id", d.id);
    if (ep.failing_since) await admin.from("webhook_endpoints").update({ failing_since: null }).eq("id", ep.id);
    return "sent" as const;
  }
  if (verdict === "gone") {
    await admin.from("webhook_deliveries").update({ status: "failed", attempts, last_code: r.code, last_error: "The receiver answered 410 Gone" }).eq("id", d.id);
    await disable(admin, ep.id, "The receiver answered 410 Gone, so Sigmere stopped sending.");
    return "failed" as const;
  }
  const next = nextAttempt(attempts, now);
  await admin.from("webhook_deliveries").update({
    status: next ? "pending" : "failed", attempts, last_code: r.code, last_error: r.error, ...(next ? { next_attempt_at: next.toISOString() } : {}),
  }).eq("id", d.id);
  const since = ep.failing_since ? new Date(ep.failing_since) : now;
  if (!ep.failing_since) await admin.from("webhook_endpoints").update({ failing_since: now.toISOString() }).eq("id", ep.id);
  else if (now.getTime() - since.getTime() > DISABLE_AFTER_HOURS * 3600_000) {
    await disable(admin, ep.id, `Every delivery failed for ${DISABLE_AFTER_HOURS / 24} days, so Sigmere stopped sending. Fix the receiver, then switch it back on.`);
  }
  return next ? ("retry" as const) : ("failed" as const);
}

async function disable(admin: SupabaseClient, endpointId: string, reason: string) {
  await admin.from("webhook_endpoints").update({ enabled: false, disabled_reason: reason }).eq("id", endpointId);
  await admin.from("webhook_deliveries").update({ status: "failed", last_error: "Endpoint switched off" }).eq("endpoint_id", endpointId).eq("status", "pending");
}

/** The every-minute job: claim what's due, send it, record results. */
export async function runWebhookJob(admin: SupabaseClient) {
  const { data, error } = await admin.rpc("claim_webhook_deliveries", { p_limit: 100 });
  if (error) throw error;
  const due = (data as Delivery[] | null) ?? [];
  if (!due.length) return { claimed: 0 };
  const ids = [...new Set(due.map((d) => d.endpoint_id))];
  const { data: eps } = await admin.from("webhook_endpoints").select("id, url, enabled, failing_since").in("id", ids);
  const byId = new Map(((eps as Endpoint[] | null) ?? []).map((e) => [e.id, e]));
  const tally = { claimed: due.length, sent: 0, retry: 0, failed: 0 };
  const deadline = Date.now() + 45_000;
  // one endpoint at a time keeps a slow receiver from holding up others for long; endpoints run in parallel
  await Promise.all(ids.map(async (id) => {
    const ep = byId.get(id);
    for (const d of due.filter((x) => x.endpoint_id === id).sort((a, b) => a.created_at.localeCompare(b.created_at))) {
      if (!ep || !ep.enabled) { await admin.from("webhook_deliveries").update({ status: "failed", last_error: "Endpoint switched off" }).eq("id", d.id); tally.failed++; continue; }
      if (Date.now() > deadline) break; // the claim lapses in 5 minutes and the next run picks these up
      const r = await deliverOne(admin, d, ep);
      tally[r]++;
      if (r !== "sent") ep.failing_since ??= new Date().toISOString();
      else ep.failing_since = null;
    }
  }));
  return tally;
}
