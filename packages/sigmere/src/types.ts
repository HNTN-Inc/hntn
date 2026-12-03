/** Shared domain types. Mirrors supabase/migrations (schema `sigmere`). */
export const CHANNELS = [
  "google_ads", "google_organic", "google_maps", "meta_paid", "meta_organic", "bing_ads", "bing_organic",
  "tiktok", "linkedin", "ai_assistant", "email", "referral", "direct", "other",
] as const;
export type Channel = (typeof CHANNELS)[number];
export type Confidence = "confirmed" | "probable" | "unknown";

export const EVENT_TYPES = [
  "pageview", "scroll", "click_outbound", "tel_tap", "mailto_tap", "sms_tap", "whatsapp_tap",
  "form_start", "form_field_exit", "form_submit", "booking_click", "booking_confirm",
  "rage_click", "dead_click", "js_error", "web_vital", "heartbeat", "custom",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export type LeadKind = "call" | "form" | "booking" | "chat" | "other";
export type LeadStatus = "new" | "booked" | "showed" | "won" | "lost" | "unknown";
export type OutcomeStage = "qualified" | "booked" | "showed" | "won" | "lost" | "refund" | "cancel";
export type ValueSource = "crm" | "owner" | "local_estimate";
export type FixStatus = "draft" | "preview" | "live" | "paused" | "undone";
export type ChangeActor = "user" | "autopilot" | "sigmere_ai";
export type Verdict = "helped" | "hurt" | "neutral" | "too_early";
export type WorkspaceKind = "business" | "agency";

export const INDUSTRIES = {
  home_services: ["plumbing", "hvac", "electrical", "roofing", "renovation", "cleaning", "landscaping", "pest"],
  clinics: ["physio", "chiro", "massage", "dental", "medspa", "optometry"],
  home_care: [],
  auto_repair: [],
  legal: [],
  real_estate: [],
  ecommerce: [],
  other: [],
} as const;
