"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { supabaseServer } from "@hntn/core/supabase/server";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { logError } from "@hntn/core/log";
import { readBusiness, mergeProfiles, industryByKey, formatPhone, type BusinessProfile, type Fact } from "@hntn/sigmere";
import { crawlSite } from "@hntn/sigmere/crawl";
import { findBusiness, competitorsNearby } from "@hntn/sigmere/places";
import { siteDetail } from "@/lib/site-detail";

/** Columns kept in step with the profile (the profile keeps the source of each). */
function columnsFrom(p: BusinessProfile) {
  return {
    industry: p.industry?.value.key ?? null,
    city: p.address?.value.city ?? p.service_area?.value.city ?? null,
    region: p.address?.value.region ?? null,
    country: p.country?.value ?? null,
    ...(p.currency ? { currency: p.currency.value } : {}),
    ...(p.timezone ? { timezone: p.timezone.value } : {}),
    platform: p.platform?.value ?? null,
    booking_tools: p.booking_tools?.value ?? [],
  };
}

/**
 * Reads the homepage + up to 15 pages (and the Google profile when Places is set up) and saves
 * sites.business_profile. Owner corrections are kept.
 */
export async function readSite(siteId: string): Promise<{ ok: boolean; pages?: number; error?: string }> {
  const site = await siteDetail(siteId);
  if (!site) return { ok: false, error: "not found" };
  try {
    const pages = await crawlSite(site.domain);
    const key = process.env.GOOGLE_PLACES_API_KEY;
    let gbp = null;
    let first = readBusiness(pages, { domain: site.domain });
    if (key) {
      const a = first.address?.value;
      gbp = await findBusiness(key, { name: first.name?.value, phone: first.phone?.value, address: a ? [a.line, a.city, a.region].filter(Boolean).join(", ") : null }).catch(() => null);
      if (gbp) first = readBusiness(pages, { domain: site.domain, gbp });
    }
    const profile = mergeProfiles(site.business_profile as BusinessProfile, first);
    const db = await supabaseServer();
    const { error } = await db.from("sites").update({ business_profile: profile, profile_read_at: new Date().toISOString(), ...columnsFrom(profile) }).eq("id", siteId);
    if (error) throw error;

    // Competitors nearby → a shared city-level benchmark (Google Maps), reusable by every business there.
    if (key && gbp?.lat && gbp.lng && profile.industry && profile.address?.value.city && profile.address.value.region) {
      const c = await competitorsNearby(key, { query: profile.industry.value.label, lat: gbp.lat, lng: gbp.lng, excludeName: gbp.name }).catch(() => null);
      if (c) {
        const code = `${profile.address.value.region.toLowerCase()}:${profile.address.value.city.toLowerCase().replace(/\s+/g, "-")}`;
        const today = new Date().toISOString().slice(0, 10);
        const rows = [{ industry: profile.industry.value.key, geo_level: "city", geo_code: code, metric: "competitors", p25: null, p50: c.count, p75: null, n: c.count, source: "google_places", as_of: today }];
        if (c.avgRating !== null) rows.push({ ...rows[0]!, metric: "competitor_rating", p50: c.avgRating });
        await supabaseAdmin().from("benchmarks").upsert(rows.filter((r) => r.n > 0));
      }
    }
    revalidatePath(`/start/${siteId}`, "layout");
    return { ok: true, pages: pages.length };
  } catch (err) {
    await logError(err, { app: "sigmere-app", route: "/start/read", siteId });
    return { ok: false, error: "read failed" };
  }
}

const EDITABLE = ["name", "phone", "industry", "services", "service_area", "hours", "booking_tools", "platform", "client_value"] as const;
export type EditableField = (typeof EDITABLE)[number];

/** "Not right?" → the owner's answer replaces the detected value and survives every re-read. */
export async function saveFact(siteId: string, field: EditableField, raw: string): Promise<{ error?: string }> {
  if (!EDITABLE.includes(field)) return { error: "Can't change that here." };
  const site = await siteDetail(siteId);
  if (!site) return { error: "Not found." };
  const value = raw.trim().slice(0, 500);
  const db = await supabaseServer();

  if (field === "client_value") {
    const dollars = Number(value.replace(/[$,\s]/g, ""));
    if (!value) {
      const { error } = await db.from("sites").update({ avg_client_value_cents: null, value_source: null }).eq("id", siteId);
      return error ? { error: "Couldn’t save that." } : {};
    }
    if (!Number.isFinite(dollars) || dollars <= 0 || dollars > 1_000_000) return { error: "Enter an amount in dollars, like 450." };
    const { error } = await db.from("sites").update({ avg_client_value_cents: Math.round(dollars * 100), value_source: "owner" }).eq("id", siteId);
    revalidatePath(`/start/${siteId}/business`);
    return error ? { error: "Couldn’t save that." } : {};
  }

  const p = { ...(site.business_profile as BusinessProfile) } as BusinessProfile & Record<string, unknown>;
  const mine = <T,>(v: T): Fact<T> => ({ value: v, source: "You told us", confidence: "confirmed" });
  const list = (s: string) => s.split(/\s*,\s*/).filter(Boolean).slice(0, 12);
  switch (field) {
    case "industry": {
      const def = industryByKey(value);
      if (!def) return { error: "Pick one from the list." };
      p.industry = mine({ group: def.group, key: def.key, label: def.label });
      break;
    }
    case "phone": {
      const f = formatPhone(value);
      if (!f) return { error: "That doesn’t look like a phone number." };
      p.phone = mine(f);
      break;
    }
    case "services":
    case "booking_tools":
      p[field] = mine(list(value));
      break;
    case "service_area":
      p.service_area = mine({ city: p.service_area?.value.city ?? p.address?.value.city ?? null, region: p.address?.value.region ?? null, towns: list(value) });
      break;
    default:
      if (!value) return { error: "Type the right answer, or leave it." };
      p[field] = mine(value);
  }
  p.v = 1;
  p.edited = [...new Set([...(p.edited ?? []), field])];
  const { error } = await db.from("sites").update({ business_profile: p, ...columnsFrom(p) }).eq("id", siteId);
  if (error) {
    await logError(error, { app: "sigmere-app", route: "/start/saveFact", siteId });
    return { error: "Couldn’t save that." };
  }
  revalidatePath(`/start/${siteId}/business`);
  return {};
}

export async function finishOnboarding(siteId: string) {
  const db = await supabaseServer();
  await db.from("sites").update({ onboarded_at: new Date().toISOString() }).eq("id", siteId).is("onboarded_at", null);
  redirect(`/${siteId}/overview`);
}
