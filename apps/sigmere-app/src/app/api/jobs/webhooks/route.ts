import { NextResponse } from "next/server";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { cronAllowed } from "@/lib/cron-auth";
import { runWebhookJob } from "@/lib/webhooks";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Called by pg_cron every minute when deliveries are due. */
export async function POST(req: Request) {
  const admin = supabaseAdmin();
  if (!(await cronAllowed(admin, req))) return NextResponse.json({ ok: false }, { status: 401 });
  const report = await runWebhookJob(admin);
  return NextResponse.json({ ok: true, report });
}
