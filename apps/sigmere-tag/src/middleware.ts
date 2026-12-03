import { NextResponse, type NextRequest } from "next/server";

/** tag.sigmere.com serves nothing but /s, /c, /hb, /f. Everything else goes to sigmere.com. */
export function middleware(req: NextRequest) {
  const p = req.nextUrl.pathname;
  if (/^\/(s|f)\/[^/]+$/.test(p) || p === "/c" || p === "/hb") return NextResponse.next();
  return NextResponse.redirect("https://sigmere.com", 308);
}
export const config = { matcher: "/((?!_next).*)" };
