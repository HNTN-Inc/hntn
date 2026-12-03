# Sigmere build phases

One PR per phase, in order. Each gets a preview, a gap list, and John's OK before merge.

| Phase | Scope | Status |
|---|---|---|
| 0 | Foundations: monorepo, brand kit + tokens, schema `sigmere` + RLS, auth, error logging, Vercel projects + domains | Merged |
| 1 | Tag + ingest | **In review** |
| 2 | Onboarding, auto-detect, benchmarks v1 | |
| 3 | Overview, Leads, Sources, Website, Tracking, tracking check, alerts | |
| 4 | Google Ads + money loop, GHL outcomes, owner outcome emails | |
| 5 | Journeys, Map, Leaks, Needs you, Insights, Ask | |
| 6 | Fixes, A/B tests, AI actions, Autopilot, scorecards | |
| 7 | Agency, reports, sharing, white-label, public free check, sigmere.com | |
| 8 | Meta CAPI, GBP, Clarity/GSC, first-party collection, call tracking, Stripe, data-driven attribution | Later |

## Phase 0 decisions
- **Sign-in lives on app.sigmere.com.** `sigmere.com/login` and `/signup` redirect there, so the session cookie belongs to the app and the marketing site stays static.
- **Email link + Google**, no passwords. Login doesn't create accounts (typos don't make new users); signup does.
- **Error logging without a paid service:** `onRequestError` → `sigmere.error_log` + Vercel runtime logs. Secrets, tokens and form values are never logged.
- **Agency access:** members of an agency workspace can see client workspaces whose `parent_workspace_id` is the agency (except `client_viewer`).
- **Database guards:** change summaries must be one line; network benchmarks need n ≥ 5; estimated values can't be queued for an ad platform without `estimate_approved`.
- **Next.js 15.5 (patched)** and Tailwind 3 (the brand preset is a Tailwind 3 preset).
- **Own Supabase project.** Sigmere uses project `sigmere` (`gjexcywbvjkljorwyenm`), not `mypojvyajhakjmjgcqtz`, which is the live Hinton Ad database. The migration was applied Dec 3, 2026; RLS is on all 37 tables.

## Phase 1 decisions
- **One script, one line:** `<script async src="https://tag.sigmere.com/s/{siteKey}.js"></script>`. Bundled from `apps/sigmere-tag/script/tag.ts` with esbuild; build fails if it grows past 12 KB gzipped (v1.0.0: ~5.9 KB). Cached 5 min + ETag, so a deploy reaches every site within 5 minutes.
- **Same safety rules in two places:** the tag only reads name/email/phone/postal code/message/service (shared `classifyField`), and the server re-checks every value (`sanitiseFields`). Password, card and health fields are never read. Tested end to end.
- **Consent:** Google Consent Mode, OneTrust, Cookiebot, CookieYes, or `sigmere.push(['consent','granted'|'denied'])`. Denied → no cookies, no storage, no hidden fields, no form values, no hashes; visits and leads are still counted anonymously. Quebec visitors with no consent tool get a small FR/EN opt-in banner (Law 25); `consent_settings.quebec_banner = false` turns it off.
- **Identity:** first-party `sg_vid` (400 days) + `sg_sid` (30 min idle), shared across www/apex. Cross-domain links to `cross_domains` carry `_sg`.
- **Hidden fields:** with consent, forms get `sg_vid`, `sg_sid` and stored click ids so the CRM receives them with the lead. Search and login forms are left alone. A `sg_hp` honeypot is added to every form.
- **Writes:** `/c` (Node) validates key + origin, drops bots, classifies the source and calls `sigmere.ingest(jsonb)` (service role only): events, visitor, session, one source + touch per session, leads with 24 h dedupe, "repeated" spam (4th form in an hour), cross-device merge on the same email/phone hash.
- **Test leads:** add `?sg_test=1` to any page address; leads in that browser session are marked test.
- **Install page** (`/{site}/install`): the snippet, tag status, and a live feed of the last 24 h of activity and leads with their source. Phase 2 onboarding builds on it.
