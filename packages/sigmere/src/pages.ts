/**
 * Page roles (master plan §3.10). Every page gets a type and a journey role, detected automatically:
 *   1. CMS post type / template (when the plugin or a connection says so)
 *   2. URL patterns
 *   3. page content: schema.org types, prices, forms
 *   4. visitor behaviour (where bookings start)
 * The owner can correct any page; a confirmed type is never overwritten by detection.
 * The SQL twin of `typeFromPath` is `sigmere.page_type_auto(path)`; the DB test checks they agree.
 */
export const PAGE_TYPES = [
  { key: "home", label: "Home", role: "routes" },
  { key: "service", label: "Service", role: "decides" },
  { key: "landing", label: "Landing page", role: "decides" },
  { key: "location", label: "Location / area", role: "decides" },
  { key: "pricing", label: "Pricing", role: "decides" },
  { key: "product", label: "Product", role: "decides" },
  { key: "blog", label: "Blog post / article", role: "brings" },
  { key: "faq", label: "FAQ / help", role: "answers" },
  { key: "about", label: "About / team / reviews", role: "trust" },
  { key: "contact", label: "Contact", role: "converts" },
  { key: "booking", label: "Booking", role: "converts" },
  { key: "cart", label: "Cart", role: "converts" },
  { key: "checkout", label: "Checkout", role: "converts" },
  { key: "thanks", label: "Thank-you / confirmation", role: "confirms" },
  { key: "legal", label: "Privacy / terms", role: "none" },
  { key: "other", label: "Other", role: "none" },
] as const;
export type PageType = (typeof PAGE_TYPES)[number]["key"];

export const PAGE_ROLES = {
  routes: "Starts and routes",
  brings: "Brings people in",
  decides: "Decides",
  answers: "Answers doubts",
  trust: "Builds trust",
  converts: "Converts",
  confirms: "Confirms",
  none: "Not in the journey",
} as const;
export type PageRole = keyof typeof PAGE_ROLES;

export const pageTypeLabel = (t: string | null | undefined) => PAGE_TYPES.find((p) => p.key === t)?.label ?? "—";
export const roleOf = (t: PageType): PageRole => PAGE_TYPES.find((p) => p.key === t)!.role;
export const isPageType = (t: string): t is PageType => PAGE_TYPES.some((p) => p.key === t);

/** Lead lights and booking/call checks only run on Decides and Converts pages (§3.10 rule). */
export const checksApply = (t: PageType) => ["decides", "converts"].includes(roleOf(t));

export type DetectedBy = "cms" | "url" | "content" | "behaviour" | "owner";

/**
 * URL patterns, most specific first. Order matters: "/services/pricing" is pricing, "/blog/our-services" is a blog post.
 * Keep in step with sigmere.page_type_auto() in the v2 journey-map migration.
 */
export const URL_RULES: [PageType, RegExp][] = [
  ["thanks", /(^|\/)(thank-?you|thanks|merci|confirm(ation|ed)?|order-received|success)(\/|$)/],
  ["checkout", /(^|\/)(checkout|check-out|payment)(\/|$)/],
  ["cart", /(^|\/)(cart|basket|bag)(\/|$)/],
  ["legal", /(^|\/)(privacy|privacy-policy|terms|terms-of-service|terms-and-conditions|cookies?|cookie-policy|accessibility|legal|disclaimer)(\/|$)/],
  ["blog", /(^|\/)(blog|news|articles?|posts?|resources|insights|tips)(\/|$)|^\/\d{4}\/\d{2}\//],
  ["pricing", /(^|\/)(pricing|prices|rates|fees|cost|costs|packages|plans)(\/|$)/],
  ["booking", /(^|\/)(book|book-now|book-online|booking|bookings|appointments?|schedule|request-(an-)?appointment|reserve)(\/|$)/],
  ["contact", /(^|\/)(contact|contact-us|get-a-quote|quote|free-quote|estimate|free-estimate|get-in-touch)(\/|$)/],
  ["faq", /(^|\/)(faq|faqs|help|support|questions)(\/|$)/],
  ["about", /(^|\/)(about|about-us|team|our-team|staff|meet-the-team|reviews|testimonials|why-us)(\/|$)/],
  ["product", /(^|\/)(product|products|shop|store|collections?|item)(\/|$)/],
  ["location", /(^|\/)(locations?|areas?|service-areas?|areas-we-serve|cities|near-me)(\/|$)/],
  ["landing", /(^|\/)(lp|landing|offer|promo|special|campaign)(\/|$)/],
  ["service", /(^|\/)(services?|treatments?|what-we-do|solutions|conditions|therapies|our-services|practice-areas?)(\/|$)/],
];

export function normPath(path: string | null | undefined): string {
  let p = (path ?? "/").split(/[?#]/)[0]!.toLowerCase();
  if (!p.startsWith("/")) p = `/${p}`;
  if (p.length > 1) p = p.replace(/\/+$/, "");
  return p || "/";
}

export function typeFromPath(path: string | null | undefined): PageType | null {
  const p = normPath(path);
  if (p === "/" || /^\/(home|index(\.html?|\.php)?)$/.test(p)) return "home";
  for (const [t, re] of URL_RULES) if (re.test(p)) return t;
  return null;
}

export interface PageContent {
  /** schema.org @type values on the page */
  schemaTypes?: string[];
  title?: string | null;
  headings?: string[];
  /** a "$123" / "from $" price on the page */
  hasPrice?: boolean;
  hasForm?: boolean;
  /** CMS post type or template, e.g. "post", "product", "page-services" */
  cmsType?: string | null;
}

const CMS: [PageType, RegExp][] = [
  ["product", /^(product|product_variation)$/],
  ["blog", /^(post|article|news)$/],
  ["service", /service/],
  ["location", /location|area/],
  ["faq", /faq/],
  ["about", /team|staff|testimonial|review/],
];

/**
 * Best type for a page, with what decided it. Null = can't classify (the UI shows "—").
 * URL beats content except when the URL says nothing; content beats a generic URL.
 */
export function detectPageType(path: string, c: PageContent = {}): { type: PageType; by: DetectedBy } | null {
  if (c.cmsType) for (const [t, re] of CMS) if (re.test(c.cmsType.toLowerCase())) return { type: t, by: "cms" };
  const byUrl = typeFromPath(path);
  if (byUrl) return { type: byUrl, by: "url" };
  const schema = (c.schemaTypes ?? []).join(" ");
  if (/\bProduct\b/.test(schema)) return { type: "product", by: "content" };
  if (/\bFAQPage\b/.test(schema)) return { type: "faq", by: "content" };
  if (/\b(BlogPosting|NewsArticle|Article)\b/.test(schema)) return { type: "blog", by: "content" };
  if (/\b(Service|MedicalProcedure|MedicalTherapy|OfferCatalog)\b/.test(schema)) return { type: "service", by: "content" };
  const words = `${c.title ?? ""} ${(c.headings ?? []).join(" ")}`.toLowerCase();
  if (/\b(pricing|prices|our rates|fees)\b/.test(words) && c.hasPrice) return { type: "pricing", by: "content" };
  if (/\b(book (an|your) appointment|book online|request an appointment)\b/.test(words) && c.hasForm) return { type: "booking", by: "content" };
  if (/\b(contact us|get a (free )?quote|free estimate)\b/.test(words) && c.hasForm) return { type: "contact", by: "content" };
  if (/\b(faq|frequently asked)\b/.test(words)) return { type: "faq", by: "content" };
  return null;
}

/** "$1,200", "from $99", "CA$45" on the page text. */
export const hasPriceText = (text: string) => /(?:from\s*)?(?:CA|US|C)?\$\s?\d[\d,]*(?:\.\d{2})?/i.test(text);

/**
 * Behaviour (detection step 4): a page where at least 40% of form starts or booking clicks happen
 * (and at least 10 of them) is where people convert. Only fills pages nothing else could type.
 */
export function typeFromBehaviour(starts: { path: string; n: number; booking: number }[]): Map<string, PageType> {
  const out = new Map<string, PageType>();
  const total = starts.reduce((s, x) => s + x.n, 0);
  for (const s of starts) {
    if (s.n >= 10 && total > 0 && s.n / total >= 0.4) out.set(normPath(s.path), s.booking * 2 >= s.n ? "booking" : "contact");
  }
  return out;
}
