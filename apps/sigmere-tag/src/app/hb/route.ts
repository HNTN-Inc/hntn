import { CORS } from "@/lib/http";

export const runtime = "edge";

/** Phase 1: validate site_key + origin, drop bots, write events. Phase 0 accepts and discards. */
export async function POST() {
  return new Response(null, { status: 204, headers: CORS });
}
export { options as OPTIONS } from "@/lib/http";
