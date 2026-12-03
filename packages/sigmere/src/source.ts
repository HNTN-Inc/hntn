/**
 * Source classification (spec §7.1). Rules table, first match wins.
 * Works without UTMs: click IDs → Sigmere's own `sg` param → UTMs (respected, never required)
 * → referrer → in-app browser → direct.
 */
import type { Channel, Confidence } from "./types.ts";

export interface SourceInput {
  /** Query parameters of the landing URL. */
  params: Record<string, string | undefined>;
  /** document.referrer as sent by the tag ("" when none). */
  referrer: string;
  /** User agent of the visitor. */
  ua: string;
  /** The site's own domain, e.g. "example.ca" (self-referrals are ignored). */
  siteDomain: string;
  /** Other domains the business owns (booking tool, second site): treated like self. */
  ownDomains?: string[];
}

export interface ClassifiedSource {
  channel: Channel;
  confidence: Confidence;
  platform: string | null;
  click_id_type: string | null;
  click_id: string | null;
  campaign_id: string | null;
  utm: Record<string, string>;
  /** Which rule matched, for debugging and the "why" in the UI. */
  detected_by: string;
}

const CLICK_IDS = ["gclid", "gbraid", "wbraid", "msclkid", "ttclid", "li_fat_id", "fbclid"] as const;
const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id"] as const;

/** `sg` parameter values set by Sigmere's connectors, e.g. sg=meta.1234 or sg=gbp. */
const SG_CHANNELS: Record<string, Channel> = {
  meta: "meta_paid",
  meta_paid: "meta_paid",
  gbp: "google_maps",
  google_maps: "google_maps",
  google_ads: "google_ads",
  bing_ads: "bing_ads",
  tiktok: "tiktok",
  linkedin: "linkedin",
  email: "email",
};

const AI_HOSTS = ["chatgpt.com", "chat.openai.com", "perplexity.ai", "gemini.google.com", "copilot.microsoft.com", "claude.ai", "you.com", "meta.ai"];

function host(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

const isSameOrSub = (h: string, domain: string) => h === domain || h.endsWith(`.${domain}`);

/** "google.ca", "www.google.co.uk", "google.com" → true. Not gemini/maps sub-products. */
const isGoogleSearch = (h: string) => /(^|\.)google\.[a-z.]{2,6}$/.test(h) && !h.startsWith("gemini.");
const isGoogleMaps = (h: string, ref: string) =>
  h.startsWith("maps.google.") || (isGoogleSearch(h) && /\/maps(\/|$|\?)/.test(ref)) || h === "maps.app.goo.gl";

export function inAppBrowser(ua: string): "instagram" | "facebook" | "tiktok" | "linkedin" | null {
  if (/Instagram/i.test(ua)) return "instagram";
  if (/FBAN|FBAV|FB_IAB|FBIOS/.test(ua)) return "facebook";
  if (/musical_ly|TikTok|BytedanceWebview|trill_/i.test(ua)) return "tiktok";
  if (/LinkedInApp/i.test(ua)) return "linkedin";
  return null;
}

function utmChannel(utm: Record<string, string>): { channel: Channel; confidence: Confidence } | null {
  const src = (utm.utm_source ?? "").toLowerCase();
  const med = (utm.utm_medium ?? "").toLowerCase();
  if (!src && !med) return null;
  const paid = /^(cpc|ppc|paid|paidsearch|paid_social|paidsocial|cpm|display|ads?)$/.test(med);
  if (/^(gbp|gmb|google_business|googlebusiness|google_my_business)$/.test(src) || /^(gbp|gmb)$/.test(med)) return { channel: "google_maps", confidence: "probable" };
  if (/google/.test(src)) return { channel: paid ? "google_ads" : "google_organic", confidence: "probable" };
  if (/^(facebook|fb|instagram|ig|meta)$/.test(src)) return { channel: paid ? "meta_paid" : "meta_organic", confidence: "probable" };
  if (/^(bing|microsoft)$/.test(src)) return { channel: paid ? "bing_ads" : "bing_organic", confidence: "probable" };
  if (/tiktok/.test(src)) return { channel: "tiktok", confidence: "probable" };
  if (/linkedin/.test(src)) return { channel: "linkedin", confidence: "probable" };
  if (/^(chatgpt|openai|perplexity|gemini|copilot|claude)/.test(src)) return { channel: "ai_assistant", confidence: "probable" };
  if (/e-?mail|newsletter/.test(med) || /e-?mail|newsletter|mailchimp|klaviyo/.test(src)) return { channel: "email", confidence: "probable" };
  return { channel: "other", confidence: "probable" };
}

export function classifySource(input: SourceInput): ClassifiedSource {
  const p = Object.fromEntries(Object.entries(input.params).filter(([, v]) => typeof v === "string" && v.length > 0)) as Record<string, string>;
  const utm = Object.fromEntries(UTM_KEYS.filter((k) => p[k]).map((k) => [k, p[k]!.slice(0, 200)]));
  const base = { platform: null, click_id_type: null, click_id: null, campaign_id: utm.utm_id ?? null, utm };
  const out = (channel: Channel, confidence: Confidence, detected_by: string, extra: Partial<ClassifiedSource> = {}): ClassifiedSource => ({
    ...base,
    channel,
    confidence,
    detected_by,
    ...extra,
  });
  const click = (type: (typeof CLICK_IDS)[number]) => ({ click_id_type: type, click_id: p[type]!.slice(0, 500) });

  // 1. Google Ads click IDs
  for (const k of ["gclid", "gbraid", "wbraid"] as const) if (p[k]) return out("google_ads", "confirmed", k, { platform: "google", ...click(k) });

  // 2. Sigmere's own `sg` parameter: "<channel>[.<campaign id>]"
  if (p.sg) {
    const [key, campaign] = p.sg.toLowerCase().split(".", 2);
    const ch = SG_CHANNELS[key ?? ""];
    if (ch) {
      const fb = p.fbclid ? click("fbclid") : {};
      return out(ch, "confirmed", "sg", { platform: ch.split("_")[0] ?? null, campaign_id: campaign ?? base.campaign_id, ...fb });
    }
  }

  // 3–5. Other ad click IDs
  if (p.msclkid) return out("bing_ads", "confirmed", "msclkid", { platform: "microsoft", ...click("msclkid") });
  if (p.ttclid) return out("tiktok", "confirmed", "ttclid", { platform: "tiktok", ...click("ttclid") });
  if (p.li_fat_id) return out("linkedin", "confirmed", "li_fat_id", { platform: "linkedin", ...click("li_fat_id") });

  // 6–7. fbclid without the sg marker: Meta can't be told apart from organic without it.
  if (p.fbclid) {
    const u = utmChannel(utm);
    if (u?.channel === "meta_paid") return out("meta_paid", "probable", "fbclid+utm", { platform: "meta", ...click("fbclid") });
    return out("meta_organic", "probable", "fbclid", { platform: "meta", ...click("fbclid") });
  }

  // UTMs: respected, never required.
  const u = utmChannel(utm);
  if (u) return out(u.channel, u.confidence, "utm");

  // 8–12. Referrer
  const ref = input.referrer || "";
  const h = ref ? host(ref) : null;
  const own = [input.siteDomain, ...(input.ownDomains ?? [])].map((d) => d.toLowerCase().replace(/^www\./, ""));
  if (h && !own.some((d) => isSameOrSub(h, d))) {
    if (AI_HOSTS.some((a) => isSameOrSub(h, a))) return out("ai_assistant", "confirmed", "referrer", { platform: h });
    if (isGoogleMaps(h, ref)) return out("google_maps", "probable", "referrer", { platform: "google" });
    if (isGoogleSearch(h)) return out("google_organic", "probable", "referrer", { platform: "google" });
    if (isSameOrSub(h, "bing.com")) return out("bing_organic", "probable", "referrer", { platform: "microsoft" });
    if (/(^|\.)(facebook\.com|fb\.com|instagram\.com|l\.facebook\.com|lm\.facebook\.com|l\.instagram\.com)$/.test(h))
      return out("meta_organic", "probable", "referrer", { platform: "meta" });
    if (isSameOrSub(h, "tiktok.com")) return out("tiktok", "probable", "referrer", { platform: "tiktok" });
    if (isSameOrSub(h, "linkedin.com") || h === "lnkd.in") return out("linkedin", "probable", "referrer", { platform: "linkedin" });
    if (/(^|\.)(mail\.google\.com|outlook\.live\.com|outlook\.office\.com|mail\.yahoo\.com)$/.test(h)) return out("email", "probable", "referrer", { platform: h });
  }

  // 11. In-app browser (referrer is usually stripped inside these apps)
  const app = inAppBrowser(input.ua);
  if (app) {
    const ch: Channel = app === "instagram" || app === "facebook" ? "meta_organic" : app;
    return out(ch, "probable", "in_app_ua", { platform: app });
  }

  // 12. Any other external referrer
  if (h && !own.some((d) => isSameOrSub(h, d))) return out("referral", "confirmed", "referrer", { platform: h });

  // 13. Nothing to go on
  return out("direct", "unknown", "none");
}

/** True when a landing carries attribution worth starting a new touch for. */
export function hasAttribution(params: Record<string, string | undefined>): boolean {
  return [...CLICK_IDS, "sg", ...UTM_KEYS].some((k) => !!params[k]);
}
