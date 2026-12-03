/**
 * Error logging without a paid service: errors go to sigmere.error_log (service role)
 * and to stdout (Vercel runtime logs). Never logs secrets, tokens, form values or IPs.
 */
type Level = "error" | "warn" | "info";
export interface LogContext {
  app: "sigmere-web" | "sigmere-app" | "sigmere-tag" | "job";
  route?: string;
  siteId?: string;
  workspaceId?: string;
  digest?: string;
  extra?: Record<string, unknown>;
}

const REDACT = /(authorization|cookie|token|secret|password|apikey|api_key|key)/i;

function scrub(obj: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!obj) return obj;
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, REDACT.test(k) ? "[redacted]" : v]));
}

export async function logEvent(level: Level, err: unknown, ctx: LogContext): Promise<void> {
  const e = err instanceof Error ? err : new Error(String(err));
  const row = {
    level,
    app: ctx.app,
    route: ctx.route ?? null,
    site_id: ctx.siteId ?? null,
    workspace_id: ctx.workspaceId ?? null,
    message: e.message.slice(0, 2000),
    stack: (e.stack ?? "").slice(0, 8000),
    digest: ctx.digest ?? null,
    extra: scrub(ctx.extra) ?? {},
  };
  console[level === "info" ? "log" : level](`[sigmere:${ctx.app}] ${level}: ${row.message}`, ctx.route ?? "");
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) return;
  try {
    const { createClient } = await import("@supabase/supabase-js");
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
      db: { schema: "sigmere" },
      auth: { persistSession: false },
    });
    await db.from("error_log").insert(row);
  } catch {
    // Logging must never throw.
  }
}

export const logError = (err: unknown, ctx: LogContext) => logEvent("error", err, ctx);
