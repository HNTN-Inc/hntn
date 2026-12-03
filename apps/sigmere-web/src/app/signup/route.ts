import { NextResponse } from "next/server";
export function GET() {
  return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL ?? "https://app.sigmere.com"}/signup`, 307);
}
