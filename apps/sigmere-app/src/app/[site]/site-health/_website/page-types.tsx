import { Card } from "@hntn/sigmere-ui";
import { PAGE_ROLES, PAGE_TYPES, pageTypeLabel, roleOf, isPageType } from "@hntn/sigmere";
import { supabaseServer } from "@hntn/core/supabase/server";
import { setPageType } from "./actions";

const BY: Record<string, string> = {
  owner: "You set it",
  cms: "From your site's page template",
  url: "From the web address",
  content: "From what's on the page",
  behaviour: "From what visitors do there",
};

/**
 * Page roles (§3.10): every visited page with its detected type and journey role. The owner can correct any of them;
 * corrections are kept and never overwritten. "—" only for pages nothing could classify.
 */
export async function PageTypes({ siteId }: { siteId: string }) {
  const db = await supabaseServer();
  const { data, error } = await db.rpc("site_pages", { p_site: siteId, p_limit: 60 });
  const rows = (data ?? []) as { path: string; views: number; type: string | null; by: string | null; confirmed: boolean }[];
  const unknown = rows.filter((r) => !r.type).length;
  return (
    <div id="page-types" className="mt-4 scroll-mt-4">
      <Card title="Page types" source="Last 90 days · top pages by views">
        <p className="mb-3 text-sm text-sg-ink-2">
          Sigmere works out what each page is for, so the Journey Map knows when someone “saw a service” or “saw pricing”, and checks like
          the call button only run on pages that decide or convert. Fix any that are wrong; your choice sticks.
          {unknown ? ` ${unknown} ${unknown === 1 ? "page" : "pages"} couldn't be classified yet (shown as “—”).` : ""}
        </p>
        {error ? (
          <p className="text-sm text-sg-ink-2">Couldn't load your pages. Try again in a minute.</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-sg-ink-2">No page views in the last 90 days yet.</p>
        ) : (
          <div className="-mx-5 overflow-x-auto px-5">
            <table className="w-full min-w-[640px] border-collapse text-sm">
              <caption className="sr-only">Page types</caption>
              <thead>
                <tr className="text-left text-xs text-sg-muted">
                  <th scope="col" className="py-2 pr-3 font-medium">Page</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Views</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Type</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Role</th>
                  <th scope="col" className="py-2 font-medium">How we know</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const id = `pt-${r.path.replace(/[^a-z0-9]+/gi, "-")}`;
                  return (
                    <tr key={r.path} className="border-b border-sg-line-soft">
                      <td className="max-w-[18rem] truncate py-2 pr-3 font-mono text-xs">{r.path}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{r.views}</td>
                      <td className="py-2 pr-3">
                        <form action={setPageType.bind(null, siteId)} className="flex items-center gap-2">
                          <input type="hidden" name="path" value={r.path} />
                          <label htmlFor={id} className="sr-only">Type of {r.path}</label>
                          <select id={id} name="type" defaultValue={r.confirmed ? r.type ?? "" : ""} className="min-h-9 rounded-control border border-sg-line bg-sg-surface px-2 text-sm">
                            <option value="">{r.confirmed ? "Detect automatically" : `Auto: ${pageTypeLabel(r.type)}`}</option>
                            {PAGE_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                          </select>
                          <button type="submit" className="min-h-9 rounded-control border border-sg-line px-2.5 text-xs font-medium hover:border-sg-line-strong">Save</button>
                        </form>
                      </td>
                      <td className="py-2 pr-3 text-sg-ink-2">{r.type && isPageType(r.type) ? PAGE_ROLES[roleOf(r.type)] : "—"}</td>
                      <td className="py-2 text-xs text-sg-muted">{r.by ? BY[r.by] ?? r.by : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
