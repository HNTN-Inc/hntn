import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@hntn/core/supabase/middleware";

const PUBLIC = ["/login", "/signup", "/auth", "/setup", "/o", "/api/jobs", "/api/inbound", "/api/v1"];

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const { response, user, configured } = await updateSession(request);
  if (!configured) {
    if (path === "/setup") return response;
    return NextResponse.redirect(new URL("/setup", request.url));
  }
  if (!user && !PUBLIC.some((p) => path === p || path.startsWith(`${p}/`))) {
    const url = new URL("/login", request.url);
    if (path !== "/") url.searchParams.set("next", path + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  if (user && (path === "/login" || path === "/signup")) return NextResponse.redirect(new URL("/", request.url));
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|brand/|favicon.ico|robots.txt).*)"],
};
