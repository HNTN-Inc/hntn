import { NextResponse } from "next/server";
import { filterQueryString } from "@hntn/sigmere";
import { supabaseServer } from "@hntn/core/supabase/server";

export const dynamic = "force-dynamic";
const err = (status: number, message: string) => NextResponse.json({ error: { message } }, { status });

/** Saved views for this site: yours plus the ones your team shared. */
export async function GET(_req: Request, { params }: { params: Promise<{ site: string }> }) {
  const { site } = await params;
  const db = await supabaseServer();
  const [{ data: user }, { data, error }] = await Promise.all([
    db.auth.getUser(),
    db.from("saved_views").select("id, name, query, shared, user_id").eq("site_id", site).order("name"),
  ]);
  if (error) return err(500, "Couldn't load saved views.");
  const me = user.user?.id;
  return NextResponse.json({ data: (data ?? []).map(({ user_id, ...v }) => ({ ...v, mine: user_id === me })) });
}

export async function POST(req: Request, { params }: { params: Promise<{ site: string }> }) {
  const { site } = await params;
  const body = (await req.json().catch(() => null)) as { name?: unknown; query?: unknown; shared?: unknown } | null;
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 60) : "";
  if (!name) return err(400, "Give the view a name.");
  // Only filter params are stored, normalised, so a view reapplies exactly.
  const query = filterQueryString(new URLSearchParams(typeof body?.query === "string" ? body.query : ""));
  const db = await supabaseServer();
  const { error } = await db.from("saved_views").upsert({ site_id: site, name, query, shared: body?.shared === true }, { onConflict: "site_id,user_id,name" });
  if (error) return err(error.code === "42501" ? 403 : 500, error.code === "42501" ? "You can't save views on this site." : "Couldn't save the view.");
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ site: string }> }) {
  const { site } = await params;
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return err(400, "Which view?");
  const db = await supabaseServer();
  const { error } = await db.from("saved_views").delete().eq("site_id", site).eq("id", id);
  if (error) return err(500, "Couldn't delete the view.");
  return NextResponse.json({ ok: true });
}
