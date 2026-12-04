import { NextResponse } from "next/server";
import { DIM_KEYS, type Dim } from "@hntn/sigmere";
import { supabaseServer } from "@hntn/core/supabase/server";
import { pageFilters } from "@/lib/filters";

export const dynamic = "force-dynamic";

/** Values for one filter dimension, with visit counts under the other filters. Signed-in users; RLS decides. */
export async function GET(req: Request, { params }: { params: Promise<{ site: string }> }) {
  const { site } = await params;
  const url = new URL(req.url);
  const dim = url.searchParams.get("dim") as Dim | null;
  if (!dim || !DIM_KEYS.includes(dim)) return NextResponse.json({ error: { code: "bad_request", message: "Unknown dimension." } }, { status: 400 });
  const { range, pf } = pageFilters(url.searchParams);
  const db = await supabaseServer();
  const { data, error } = await db.rpc("filter_values", { p_site: site, p_from: range.from.toISOString(), p_to: range.to.toISOString(), p_f: pf, p_dim: dim });
  if (error) return NextResponse.json({ error: { code: "server_error", message: "Couldn't load values." } }, { status: 500 });
  return NextResponse.json({ data: data ?? [] }, { headers: { "cache-control": "no-store" } });
}
