import "server-only";
import type { SupabaseClient } from "@/lib/loop/types";

const TAG_BASE = process.env.NEXT_PUBLIC_TAG_URL ?? "https://tag.sigmere.com";
const rid = () => crypto.randomUUID().replace(/-/g, "").slice(0, 22);

/**
 * Test lead: send a marked test form through the real collect endpoint (exactly as a browser would), wait until
 * it lands, then remove the test visit so it never counts. The lead stays as is_test proof, and the run is
 * recorded for the accuracy scorecard. Nothing touches the business's website or ad accounts.
 */
export async function runTestLead(admin: SupabaseClient, site: { id: string; domain: string; site_key: string }, trigger: "auto" | "manual") {
  const v = `sgtest_${rid()}`;
  const s = `sgtest_${rid()}`;
  const t0 = Date.now();
  const url = `https://${site.domain}/`;
  const body = {
    k: site.site_key, v, s, n: 1, c: "u", wd: 0, lt: t0 - 9000, tv: "test", a: { q: {}, r: "" },
    e: [
      { t: "pageview", ts: t0 - 9000, u: url, p: { title: "Sigmere test lead" } },
      { t: "form_submit", ts: t0 - 1000, u: url, p: { f: "sigmere-test", fn: ["name"], hp: 0, ms: 7000, test: 1, fields: { name: "Sigmere test lead" } } },
    ],
  };
  const record = async (ok: boolean, detail: string) => {
    await admin.from("accuracy_tests").insert({ site_id: site.id, ok, seconds: ok ? (Date.now() - t0) / 1000 : null, detail, trigger });
    return { ok, message: detail };
  };
  const res = await fetch(`${TAG_BASE}/c`, {
    method: "POST",
    headers: {
      "content-type": "text/plain;charset=UTF-8",
      origin: `https://${site.domain}`,
      "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!res || res.status >= 400) return record(false, `The collect endpoint refused the test (${res?.status ?? "no answer"}).`);

  for (let i = 0; i < 12; i++) {
    const { data } = await admin.from("leads").select("id").eq("site_id", site.id).eq("visitor_id", v).eq("is_test", true).maybeSingle();
    if (data) {
      const secs = ((Date.now() - t0) / 1000).toFixed(1);
      await admin.rpc("retract_test_visit", { p_site: site.id, p_visitor: v });
      return record(true, `Test lead reached Sigmere in ${secs} s, then its visit was removed so it doesn't count.`);
    }
    await new Promise((r) => setTimeout(r, 750));
  }
  return record(false, "The test lead didn't arrive within 10 seconds. The tag endpoint may be down.");
}
