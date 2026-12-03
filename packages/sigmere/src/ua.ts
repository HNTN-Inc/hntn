/** Small, dependency-free UA parsing: enough for device/browser breakdowns and bot filtering. */
import { inAppBrowser } from "./source.ts";

export function parseUa(ua: string): { device: "phone" | "tablet" | "desktop"; browser: string; in_app: string | null } {
  const tablet = /iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua);
  const phone = !tablet && /Mobi|iPhone|iPod|Android.*Mobile|Windows Phone/i.test(ua);
  const browser = /Edg\//.test(ua)
    ? "edge"
    : /SamsungBrowser/.test(ua)
      ? "samsung"
      : /OPR\/|Opera/.test(ua)
        ? "opera"
        : /Firefox|FxiOS/.test(ua)
          ? "firefox"
          : /Chrome|CriOS/.test(ua)
            ? "chrome"
            : /Safari/.test(ua)
              ? "safari"
              : "other";
  return { device: tablet ? "tablet" : phone ? "phone" : "desktop", browser, in_app: inAppBrowser(ua) };
}

const BOT_UA =
  /bot|crawl|spider|slurp|scrap|fetch|curl|wget|python-|httpx|axios|node-fetch|go-http|java\/|okhttp|headless|phantom|puppeteer|playwright|selenium|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|preview|facebookexternalhit|embedly|whatsapp\/|telegrambot|discordbot|slackbot|bingpreview|google-inspectiontool|apis-google|mediapartners|adsbot|feedfetcher|ahrefs|semrush|mj12|dotbot|petalbot|yandex|baidu|bytespider|gptbot|claudebot|perplexitybot|ccbot|amazonbot|applebot/i;

/**
 * Bot check from the UA plus signals the tag sends: navigator.webdriver, and timing that a person can't produce
 * (events stamped before the page loaded, or far in the future).
 */
export function botReason(ua: string, signals: { webdriver?: boolean; loadTs?: number; eventTs?: number[]; now: number }): string | null {
  if (!ua || ua.length < 20) return "no_ua";
  if (BOT_UA.test(ua)) return "ua";
  if (signals.webdriver) return "webdriver";
  const ts = signals.eventTs ?? [];
  if (ts.some((t) => t > signals.now + 5 * 60_000)) return "future_ts";
  if (signals.loadTs && ts.some((t) => t < signals.loadTs! - 1000)) return "ts_before_load";
  return null;
}
