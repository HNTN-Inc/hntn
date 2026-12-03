/**
 * Google Places API (New): find the business's Google profile and count competitors nearby.
 * Needs GOOGLE_PLACES_API_KEY (server only). Without it these return null and the UI shows "—".
 */
import type { GbpPlace } from "./detect.ts";

const BASE = "https://places.googleapis.com/v1/places:searchText";
const FIELDS = "places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.primaryType,places.types,places.regularOpeningHours.weekdayDescriptions,places.rating,places.userRatingCount,places.location";

interface RawPlace {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  nationalPhoneNumber?: string;
  primaryType?: string;
  types?: string[];
  regularOpeningHours?: { weekdayDescriptions?: string[] };
  rating?: number;
  userRatingCount?: number;
  location?: { latitude: number; longitude: number };
}

async function search(key: string, body: Record<string, unknown>): Promise<RawPlace[]> {
  const res = await fetch(BASE, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELDS },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`places ${res.status}`);
  return ((await res.json()) as { places?: RawPlace[] }).places ?? [];
}

const digits = (s?: string | null) => (s ?? "").replace(/\D/g, "").slice(-10);

/** Match by phone first, then name + address. */
export async function findBusiness(key: string, q: { name?: string | null; phone?: string | null; address?: string | null }): Promise<(GbpPlace & { lat: number | null; lng: number | null }) | null> {
  const text = [q.name, q.address].filter(Boolean).join(", ");
  if (!text && !q.phone) return null;
  const results = await search(key, { textQuery: text || q.phone, regionCode: "CA", pageSize: 5 });
  const hit = results.find((p) => q.phone && digits(p.nationalPhoneNumber) === digits(q.phone)) ?? (q.name ? results.find((p) => p.displayName?.text.toLowerCase() === q.name!.toLowerCase()) : undefined);
  if (!hit) return null;
  return {
    name: hit.displayName?.text ?? "",
    phone: hit.nationalPhoneNumber ?? null,
    address: hit.formattedAddress ?? null,
    primary_type: hit.primaryType ?? null,
    types: hit.types ?? [],
    hours: hit.regularOpeningHours?.weekdayDescriptions ?? null,
    rating: hit.rating ?? null,
    reviews: hit.userRatingCount ?? null,
    lat: hit.location?.latitude ?? null,
    lng: hit.location?.longitude ?? null,
  };
}

/** Competitors within ~10 km: count and average rating (Places returns at most 20 per page). */
export async function competitorsNearby(key: string, q: { query: string; lat: number; lng: number; excludeName?: string }): Promise<{ count: number; avgRating: number | null; capped: boolean }> {
  const results = await search(key, { textQuery: q.query, pageSize: 20, locationBias: { circle: { center: { latitude: q.lat, longitude: q.lng }, radius: 10_000 } } });
  const others = results.filter((p) => p.displayName?.text !== q.excludeName);
  const rated = others.filter((p) => typeof p.rating === "number");
  return {
    count: others.length,
    avgRating: rated.length ? Math.round((rated.reduce((s, p) => s + p.rating!, 0) / rated.length) * 10) / 10 : null,
    capped: results.length >= 20,
  };
}
