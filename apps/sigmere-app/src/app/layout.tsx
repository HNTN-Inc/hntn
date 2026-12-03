import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Sigmere", template: "%s · Sigmere" },
  description: "From ad click to booked job.",
  icons: {
    icon: [{ url: "/brand/icons/favicon.svg", type: "image/svg+xml" }, { url: "/brand/icons/favicon.ico" }],
    apple: "/brand/icons/apple-touch-icon.png",
  },
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#0F1A1C", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-CA">
      <body>{children}</body>
    </html>
  );
}
