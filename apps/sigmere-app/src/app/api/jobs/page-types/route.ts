import { NextResponse } from "next/server";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { cronAllowed } from "@/lib/cron-auth";
import { runPageTypesJob } from "@/lib/page-types/job";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Nightly (pg_cron → pg_net, bearer secret from Vault): detect page types from templates, content and behaviour. */
export async function POST(req: Request) {
  const admin = supabaseAdmin();
  if (!(await cronAllowed(admin, req))) return NextResponse.json({ ok: false }, { status: 401 });
  const report = await runPageTypesJob(admin);
  return NextResponse.json({ ok: true, report });
}
