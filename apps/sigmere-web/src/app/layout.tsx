import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://sigmere.com"),
  title: { default: "Sigmere · From ad click to booked job", template: "%s · Sigmere" },
  description: "One tag. Accurate numbers. Fixes that pay for themselves.",
  icons: {
    icon: [{ url: "/brand/icons/favicon.svg", type: "image/svg+xml" }, { url: "/brand/icons/favicon.ico" }],
    apple: "/brand/icons/apple-touch-icon.png",
  },
  openGraph: {
    title: "Sigmere · From ad click to booked job",
    description: "One tag. Accurate numbers. Fixes that pay for themselves.",
    images: [{ url: "/brand/social/sigmere-og-1200x630.png", width: 1200, height: 630 }],
  },
};
export const viewport: Viewport = { themeColor: "#F5F6F3", width: "device-width", initialScale: 1 };

// Sigmere's own tag on sigmere.com (approved by John, Dec 3 2026). Production only, so previews stay out of the numbers.
const SIGMERE_TAG = "https://tag.sigmere.com/s/69cd65e2532b489c99a4167c31633ee6.js";
const isProd = process.env.VERCEL_ENV === "production";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-CA">
      <head>{isProd && <script async src={SIGMERE_TAG} />}</head>
      <body>{children}</body>
    </html>
  );
}
