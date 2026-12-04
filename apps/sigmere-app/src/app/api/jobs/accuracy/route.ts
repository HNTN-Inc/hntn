import { NextResponse } from "next/server";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { runAccuracyJob } from "@/lib/accuracy/job";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Called by pg_cron (pg_net) every hour (accuracy: ground truth in, reconcile, score). The bearer secret lives only in Supabase Vault; we read it
 * back with the service role and compare in constant time. No env var to leak.
 */
export async function POST(req: Request) {
  const admin = supabaseAdmin();
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const { data: secret } = await admin.rpc("cron_secret");
  if (!secret || !given || !safeEqual(given, secret as string)) return NextResponse.json({ ok: false }, { status: 401 });
  const report = await runAccuracyJob(admin);
  return NextResponse.json({ ok: true, report });
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
