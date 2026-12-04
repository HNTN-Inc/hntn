import "server-only";
import type { SupabaseClient } from "@/lib/loop/types";
import { detectPageType, hasPriceText, jsonLd, normPath, pageText, titleOf, typeFromBehaviour, typeFromPath, type PageType } from "@hntn/sigmere";
import { fetchSitePage } from "@hntn/sigmere/crawl";

/** WordPress / Shopify body classes and generator hints → CMS post type or template. */
function cmsTypeOf(html: string): string | null {
  const body = html.match(/<body[^>]*class=["']([^"']*)["']/i)?.[1] ?? "";
  if (/\bsingle-product\b|\btemplate-product\b/.test(body)) return "product";
  if (/\bsingle-post\b|\btemplate-article\b/.test(body)) return "post";
  const tpl = body.match(/\bpage-template-([a-z0-9_-]+)/)?.[1] ?? body.match(/\bsingle-([a-z0-9_]+)\b/)?.[1];
  return tpl ?? null;
}

const typesOf = (o: Record<string, unknown>) => ([] as unknown[]).concat(o["@type"] ?? []).map(String);

/**
 * Nightly page-type detection (§3.10, steps 1, 3 and 4; step 2, the URL, runs in SQL at query time).
 * Only pages the URL can't classify are fetched, and confirmed (owner) types are never touched.
 */
export async function runPageTypesJob(admin: SupabaseClient, opts: { deadlineMs?: number; siteId?: string } = {}) {
  const deadline = Date.now() + (opts.deadlineMs ?? 50_000);
  let q = admin.from("sites").select("id, domain").eq("status", "live").order("last_heartbeat_at", { ascending: false }).limit(25);
  if (opts.siteId) q = q.eq("id", opts.siteId);
  const { data: sites } = await q;
  const report: { site: string; saved: number; fetched: number; error?: string }[] = [];
  for (const site of (sites ?? []) as { id: string; domain: string }[]) {
    if (Date.now() > deadline) break;
    try {
      const { data: inputs } = await admin.rpc("page_type_inputs", { p_site: site.id });
      const inp = (inputs ?? { paths: [], starts: [], confirmed: [] }) as { paths: string[]; starts: { path: string; n: number; booking: number }[]; confirmed: string[] };
      const confirmed = new Set(inp.confirmed.map(normPath));
      const rows: { path: string; type: PageType; by: "cms" | "content" | "behaviour" }[] = [];
      const todo = inp.paths.filter((p) => !confirmed.has(p) && typeFromPath(p) === null).slice(0, 12);
      let fetched = 0;
      for (let i = 0; i < todo.length && Date.now() < deadline; i += 4) {
        const pages = await Promise.all(todo.slice(i, i + 4).map((p) => fetchSitePage(p, site.domain).catch(() => null)));
        pages.forEach((page, j) => {
          if (!page) return;
          fetched++;
          const text = pageText(page.html);
          const headings = [...page.html.matchAll(/<h([1-2])[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) => m[2]!.replace(/<[^>]+>/g, " ").trim());
          const hit = detectPageType(todo[i + j]!, {
            cmsType: cmsTypeOf(page.html),
            schemaTypes: jsonLd(page.html).flatMap(typesOf),
            title: titleOf(page.html),
            headings,
            hasPrice: hasPriceText(text),
            hasForm: /<form\b/i.test(page.html),
          });
          if (hit && (hit.by === "cms" || hit.by === "content")) rows.push({ path: todo[i + j]!, type: hit.type, by: hit.by });
        });
      }
      // Behaviour fills only what nothing else could type.
      for (const [path, type] of typeFromBehaviour(inp.starts)) {
        if (!confirmed.has(path) && typeFromPath(path) === null && !rows.some((r) => r.path === path)) rows.push({ path, type, by: "behaviour" });
      }
      let saved = 0;
      if (rows.length) {
        const { data } = await admin.rpc("save_detected_page_types", { p_site: site.id, p_rows: rows });
        saved = (data as number | null) ?? 0;
      }
      report.push({ site: site.id, saved, fetched });
    } catch (e) {
      report.push({ site: site.id, saved: 0, fetched: 0, error: e instanceof Error ? e.message.slice(0, 200) : "error" });
    }
  }
  return report;
}
