import { NextResponse } from "next/server";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { receiveInboxEmail, verifySvix } from "@/lib/accuracy/inbox";

export const dynamic = "force-dynamic";

/**
 * Resend → "email.received" for the lead inbox. Signed (RESEND_WEBHOOK_SECRET); the webhook only carries the
 * email id, so the body is fetched from Resend, reduced to hashes, and dropped.
 */
export async function POST(req: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: "not configured" }, { status: 503 });
  const body = await req.text();
  if (!(await verifySvix(secret, req.headers, body))) return NextResponse.json({ ok: false }, { status: 401 });
  let evt: { type?: string; data?: { email_id?: string } };
  try { evt = JSON.parse(body); } catch { return NextResponse.json({ ok: false }, { status: 400 }); }
  if (evt.type !== "email.received" || !evt.data?.email_id) return NextResponse.json({ ok: true, ignored: true });
  try {
    const r = await receiveInboxEmail(supabaseAdmin(), evt.data.email_id);
    return NextResponse.json(r);
  } catch (e) {
    // 500 → Resend retries later
    return NextResponse.json({ ok: false, error: (e as Error).message.slice(0, 200) }, { status: 500 });
  }
}
