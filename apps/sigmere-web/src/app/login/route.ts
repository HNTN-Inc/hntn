import { NextResponse } from "next/server";
// Sign-in lives on app.sigmere.com so the session cookie belongs to the app.
export function GET() {
  return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL ?? "https://app.sigmere.com"}/login`, 307);
}
