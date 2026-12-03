/**
 * Tracking check v1 (spec §7.6), the part that runs without a headless browser:
 * read the site's HTML (same crawler as onboarding) + what the tag has actually seen, and score it.
 * Checks that need a real browser (conversion tags firing, broken forms, layout above the fold on a
 * phone) or Google Ads (results back, match rate) return `null` = "not checked yet" and don't count
 * toward the score, so the score never pretends.
 */
import { pageText, tagsOnPage, type Page } from "./detect.ts";

export type Severity = "low" | "medium" | "high" | "critical";

export interface CheckItem {
  code: string;
  label: string;
  /** true = passed, false = problem, null = can't check yet (see `unlock`) */
  ok: boolean | null;
  weight: number;
  detail: string;
  severity?: Severity;
  /** plain-words fix; becomes a Fix suggestion */
  fix?: string;
  unlock?: string;
}

export interface TagSeen {
  kind: string;
  id: string | null;
  pages: number;
  max_per_page: number;
}

export interface CheckStats {
  /** paths the tag has recorded a pageview on in the last 30 days */
  seenPaths: string[];
  /** last heartbeat or event, ISO */
  lastSeenAt: string | null;
  /** share of sessions (30 d) with consent denied or unknown, 0–1; null if no sessions */
  consentGap: number | null;
  /** leads in the last 90 days (not spam/test/duplicate) and how many have an outcome */
  leads90: number;
  leadsWithOutcome90: number;
  /** p75 LCP on phones in ms from real visitors (30 d); null if too few */
  phoneLcpP75: number | null;
  googleAdsConnected: boolean;
  /** from loop_health when Google Ads is connected */
  loop?: { uploadsEnabled: boolean; sent: number; failed: number; leads: number; matchable: number } | null;
}

export interface CheckResult {
  score: number;
  items: CheckItem[];
  tags: TagSeen[];
  pages: string[];
}

const PHONE = /(?:\+?1[\s.-]?)?\(?\b[2-9]\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/;
const CMP = /cookiebot|onetrust|cookielaw|termly|iubenda|complianz|cookieyes|osano|usercentrics|cookie-script|axeptio|didomi|quantcast\.mgr|consentmanager/i;
const CONSENT_DEFAULT = /['"]consent['"]\s*,\s*['"]default['"]/;
const THANK_YOU = /\/(thank[-_]?you|thanks|merci|confirmation|success|submitted)(\/|$|\?)/i;
const BOOKING_HOSTS = /calendly\.com|janeapp\.com|acuityscheduling\.com|square\.site|squareup\.com|setmore\.com|vagaro\.com|mindbodyonline\.com|housecallpro\.com|getjobber\.com|servicetitan\.com|booksy\.com|fresha\.com|cal\.com|noterro\.com|clinicsense\.com|leadconnectorhq\.com|msgsndr\.com/i;

const pathOf = (u: string) => {
  try {
    return new URL(u).pathname.replace(/\/$/, "") || "/";
  } catch {
    return u;
  }
};
const bodyOf = (html: string) => html.split(/<body[^>]*>/i)[1] ?? html;
const pct = (n: number) => `${Math.round(n * 100)}%`;

/** Does this page load this site's Sigmere tag? */
export function hasSigmereTag(html: string, siteKey: string): boolean {
  return html.includes(`/s/${siteKey}.js`);
}

export function runCheck(pages: Page[], opts: { siteKey: string; domain: string; crossDomains: string[]; stats: CheckStats; now?: Date }): CheckResult {
  const { stats } = opts;
  const now = opts.now ?? new Date();
  const items: CheckItem[] = [];
  const seen = new Set(stats.seenPaths.map((p) => p.replace(/\/$/, "") || "/"));
  const paths = pages.map((p) => pathOf(p.url));

  // 1. Tag on every page (in the HTML, or seen by the tag: installs through Google Tag Manager don't show in HTML)
  const missing = pages.filter((p) => !hasSigmereTag(p.html, opts.siteKey) && !seen.has(pathOf(p.url))).map((p) => pathOf(p.url));
  items.push(
    pages.length === 0
      ? { code: "tag_all_pages", label: "Tag on every page", ok: null, weight: 25, detail: "We couldn't open your site to look.", unlock: "Your site answering at its address" }
      : missing.length === 0
        ? { code: "tag_all_pages", label: "Tag on every page", ok: true, weight: 25, detail: `Found on all ${pages.length} pages we checked.` }
        : {
            code: "tag_all_pages", label: "Tag on every page", ok: false, weight: 25, severity: missing.length === pages.length ? "critical" : "high",
            detail: `Missing on ${missing.length} of ${pages.length} pages: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}`,
            fix: "Add the Sigmere line to your site's header so it loads on every page, not just some.",
          },
  );

  // 2. Tag is sending
  const ageH = stats.lastSeenAt ? (now.getTime() - new Date(stats.lastSeenAt).getTime()) / 3600_000 : null;
  items.push(
    ageH === null
      ? { code: "tag_live", label: "Tag sending data", ok: false, weight: 10, severity: "critical", detail: "Nothing received from your site yet.", fix: "Install the tag, then open your site once." }
      : ageH <= 24
        ? { code: "tag_live", label: "Tag sending data", ok: true, weight: 10, detail: `Last data ${ageH < 1 ? "under an hour" : `${Math.round(ageH)} h`} ago.` }
        : { code: "tag_live", label: "Tag sending data", ok: false, weight: 10, severity: "critical", detail: `Silent for ${Math.round(ageH)} h.`, fix: "Check the tag is still in your site's header (a theme or builder update can remove it)." },
  );

  // 3. Duplicate tags
  const tagMap = new Map<string, TagSeen>();
  for (const p of pages) {
    for (const [k, n] of tagsOnPage(p.html)) {
      const [kind, id] = k.split("|") as [string, string];
      const t = tagMap.get(k) ?? { kind, id: id || null, pages: 0, max_per_page: 0 };
      t.pages++;
      t.max_per_page = Math.max(t.max_per_page, n);
      tagMap.set(k, t);
    }
  }
  const tags = [...tagMap.values()].sort((a, b) => b.pages - a.pages);
  const dupes = tags.filter((t) => t.max_per_page > 1);
  items.push(
    pages.length === 0
      ? { code: "duplicates", label: "No tag loads twice", ok: null, weight: 10, detail: "Couldn't read your pages." }
      : dupes.length === 0
        ? { code: "duplicates", label: "No tag loads twice", ok: true, weight: 10, detail: tags.length ? `${tags.length} tag${tags.length === 1 ? "" : "s"} found, each loads once.` : "No tags found to double up." }
        : {
            code: "duplicates", label: "No tag loads twice", ok: false, weight: 10, severity: "high",
            detail: dupes.map((t) => `${t.kind}${t.id ? ` ${t.id}` : ""} loads ${t.max_per_page}× on a page`).join("; "),
            fix: "Remove the extra copy (often one in the theme and one in a plugin or Tag Manager). Double tags double-count leads.",
          },
  );

  // 4. Consent
  const html = pages.map((p) => p.html).join("\n");
  const hasGoogle = tags.some((t) => t.kind === "ga4" || t.kind === "google_ads" || t.kind === "gtm");
  const hasConsentTool = CMP.test(html) || CONSENT_DEFAULT.test(html);
  items.push(
    !hasGoogle
      ? { code: "consent", label: "Consent set up for Google tags", ok: true, weight: 10, detail: "No Google tags that need consent mode." }
      : hasConsentTool
        ? { code: "consent", label: "Consent set up for Google tags", ok: true, weight: 10, detail: "A consent tool or Google consent mode was found." }
        : {
            code: "consent", label: "Consent set up for Google tags", ok: false, weight: 10, severity: "medium",
            detail: "Google tags load with no consent banner or consent mode.",
            fix: "Add a cookie consent banner with Google consent mode. Required for Quebec visitors and keeps Google's data modelling on.",
          },
  );

  // 5. Cross-domain: booking tools on another domain need to be listed so the visit isn't split in two
  const bookingHosts = new Set<string>();
  for (const m of html.matchAll(/href=["'](https?:\/\/[^"'#\s]+)/gi)) {
    try {
      const h = new URL(m[1]!).hostname.toLowerCase().replace(/^www\./, "");
      if (BOOKING_HOSTS.test(h)) bookingHosts.add(h);
    } catch {
      /* ignore */
    }
  }
  const listed = opts.crossDomains.map((d) => d.toLowerCase().replace(/^www\./, ""));
  const gaps = [...bookingHosts].filter((h) => !listed.some((d) => h === d || h.endsWith(`.${d}`)));
  items.push(
    bookingHosts.size === 0
      ? { code: "cross_domain", label: "Booking tool joined up", ok: true, weight: 10, detail: "No outside booking tool linked." }
      : gaps.length === 0
        ? { code: "cross_domain", label: "Booking tool joined up", ok: true, weight: 10, detail: `${[...bookingHosts].join(", ")} is linked and listed.` }
        : {
            code: "cross_domain", label: "Booking tool joined up", ok: false, weight: 10, severity: "medium",
            detail: `Visitors leave for ${gaps.join(", ")} to book, and the trail stops there.`,
            fix: `Add ${gaps.join(", ")} to your cross-domain list in Settings → Tag, and put the Sigmere line on the booking page if the tool allows it.`,
          },
  );

  // 6. Phone numbers tappable
  const untappable = pages.filter((p) => PHONE.test(pageText(p.html)) && !/href=["']tel:/i.test(p.html)).map((p) => pathOf(p.url));
  items.push(
    pages.length === 0
      ? { code: "tel_links", label: "Phone numbers tap to call", ok: null, weight: 10, detail: "Couldn't read your pages." }
      : untappable.length === 0
        ? { code: "tel_links", label: "Phone numbers tap to call", ok: true, weight: 10, detail: "Every page with a phone number has a tap-to-call link." }
        : {
            code: "tel_links", label: "Phone numbers tap to call", ok: false, weight: 10, severity: "high",
            detail: `Phone number shown as plain text on ${untappable.length} page${untappable.length === 1 ? "" : "s"}: ${untappable.slice(0, 4).join(", ")}`,
            fix: "Make the number a tap-to-call link. On phones, people tap rather than type.",
          },
  );

  // 7. Call link near the top of the home page (HTML order, not a real fold: the headless check refines it)
  const home = pages[0];
  if (home) {
    const body = bodyOf(home.html);
    const topTel = body.slice(0, Math.max(4000, Math.floor(body.length * 0.2))).search(/href=["']tel:/i) >= 0;
    items.push(
      topTel
        ? { code: "call_top", label: "Call button near the top", ok: true, weight: 5, detail: "Your home page has a call link in its header area." }
        : { code: "call_top", label: "Call button near the top", ok: false, weight: 5, severity: "medium", detail: "No call link near the top of your home page (probable: checked from the page code).", fix: "Add a call button in the header or a sticky call bar on phones." },
    );
  }

  // 8. Thank-you pages tracked
  const ty = pages.filter((p) => THANK_YOU.test(new URL(p.url).pathname));
  const tyMissing = ty.filter((p) => !hasSigmereTag(p.html, opts.siteKey) && !seen.has(pathOf(p.url)));
  if (ty.length) {
    items.push(
      tyMissing.length === 0
        ? { code: "thank_you", label: "Thank-you pages tracked", ok: true, weight: 5, detail: `${ty.length} thank-you page${ty.length === 1 ? "" : "s"} tracked.` }
        : { code: "thank_you", label: "Thank-you pages tracked", ok: false, weight: 5, severity: "high", detail: `No tag on ${tyMissing.map((p) => pathOf(p.url)).join(", ")}.`, fix: "Put the Sigmere line on your thank-you pages too: that's where a lead is confirmed." },
    );
  }

  // 9. Outcomes known (booked / won), last 90 days
  if (stats.leads90 > 0) {
    const share = stats.leadsWithOutcome90 / stats.leads90;
    items.push({
      code: "outcomes", label: "Outcomes known", ok: share >= 0.5, weight: 10, severity: share >= 0.5 ? undefined : "medium",
      detail: `${pct(share)} of ${stats.leads90} leads have an outcome (booked, won or not a fit).`,
      fix: share >= 0.5 ? undefined : "Mark leads Booked / Won in Leads, or connect your CRM, so Sigmere can count real clients, not just leads.",
    });
  } else {
    items.push({ code: "outcomes", label: "Outcomes known", ok: null, weight: 10, detail: "No leads in the last 90 days yet.", unlock: "Your first leads" });
  }

  // 10. Consent gap
  if (stats.consentGap !== null) {
    items.push({
      code: "consent_gap", label: "Visitors we can follow", ok: stats.consentGap <= 0.4, weight: 5, severity: stats.consentGap <= 0.4 ? undefined : "low",
      detail: `${pct(stats.consentGap)} of visits had consent declined or not set (they're counted, but not joined up across visits).`,
      fix: stats.consentGap <= 0.4 ? undefined : "Check your consent banner isn't declining by default, and that its wording is clear.",
    });
  }

  // 11. Speed on phones (real visitors)
  if (stats.phoneLcpP75 !== null) {
    const ok = stats.phoneLcpP75 <= 2500;
    items.push({
      code: "speed", label: "Fast on phones", ok, weight: 5, severity: ok ? undefined : stats.phoneLcpP75 > 4000 ? "high" : "medium",
      detail: `Main content shows in ${(stats.phoneLcpP75 / 1000).toFixed(1)} s for most phone visitors (goal: 2.5 s).`,
      fix: ok ? undefined : "Compress the large image at the top of your pages and remove tags you no longer use.",
    });
  } else {
    items.push({ code: "speed", label: "Fast on phones", ok: null, weight: 5, detail: "Not enough phone visits measured yet.", unlock: "About 20 phone visits" });
  }

  // 12–13. Google Ads
  const loop = stats.googleAdsConnected ? stats.loop : null;
  if (!loop) {
    items.push({ code: "results_back", label: "Results sent back to Google", ok: null, weight: 10, detail: "Not connected.", unlock: "Connect Google Ads" });
    items.push({ code: "match_rate", label: "Leads matched to ad clicks", ok: null, weight: 5, detail: "Not connected.", unlock: "Connect Google Ads" });
  } else {
    const tried = loop.sent + loop.failed;
    const ok = loop.uploadsEnabled && (tried === 0 || loop.failed / tried <= 0.1);
    items.push({
      code: "results_back", label: "Results sent back to Google", ok, weight: 10, severity: ok ? undefined : "high",
      detail: !loop.uploadsEnabled ? "Google Ads is connected but sending results back is off." : tried ? `${loop.sent} of ${tried} uploads accepted in 30 days.` : "On. Nothing to send yet.",
      fix: ok ? undefined : !loop.uploadsEnabled ? "Approve sending results in Connections, so Google learns which clicks became booked jobs." : "See the rejections under Results back to Google.",
    });
    if (loop.leads >= 5) {
      const r = loop.matchable / loop.leads;
      items.push({
        code: "match_rate", label: "Leads matched to ad clicks", ok: r >= 0.6, weight: 5, severity: r >= 0.6 ? undefined : "medium",
        detail: `${Math.round(r * 100)}% of leads can be matched by Google (click id or email/phone).`,
        fix: r >= 0.6 ? undefined : "Turn on auto-tagging in Google Ads, and ask for an email or phone on your forms.",
      });
    } else items.push({ code: "match_rate", label: "Leads matched to ad clicks", ok: null, weight: 5, detail: "Needs a few more leads.", unlock: "5 leads" });
  }

  const counted = items.filter((i) => i.ok !== null);
  const total = counted.reduce((s, i) => s + i.weight, 0);
  const got = counted.filter((i) => i.ok).reduce((s, i) => s + i.weight, 0);
  return { score: total ? Math.round((got / total) * 100) : 0, items, tags, pages: paths };
}
