import { CORS, SITE_KEY } from "@/lib/http";

export const runtime = "edge";

/**
 * Stable loader: tag.sigmere.com/s/{siteKey}.js
 * Phase 0: serves a harmless no-op so an early install never breaks a page.
 * Phase 1 replaces the body with the real script (versioned file behind this loader).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const key = file.replace(/\.js$/, "");
  if (!file.endsWith(".js") || !SITE_KEY.test(key)) return new Response("/* sigmere: unknown site */", { status: 404, headers: { "Content-Type": "application/javascript; charset=utf-8", ...CORS } });
  const body = `/* sigmere tag v0 · not active yet */\n(function(){try{window.sigmere=window.sigmere||[];window.sigmere.track=window.sigmere.track||function(){};}catch(e){}})();\n`;
  return new Response(body, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      ...CORS,
    },
  });
}
export { options as OPTIONS } from "@/lib/http";
