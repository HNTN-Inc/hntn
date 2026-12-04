import "server-only";
import type { SupabaseClient } from "@/lib/loop/types";

/** Job endpoints: pg_cron sends the bearer secret kept in Vault; compared in constant time. */
export async function cronAllowed(admin: SupabaseClient, req: Request): Promise<boolean> {
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const { data: secret } = await admin.rpc("cron_secret");
  return !!secret && !!given && safeEqual(given, secret as string);
}

export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
