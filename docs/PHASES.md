# Sigmere build phases

One PR per phase, in order. Each gets a preview, a gap list, and John's OK before merge.

| Phase | Scope | Status |
|---|---|---|
| 0 | Foundations: monorepo, brand kit + tokens, schema `sigmere` + RLS, auth, error logging, Vercel projects + domains | Merged |
| 1 | Tag + ingest | Merged |
| 2 | Onboarding, auto-detect, benchmarks v1 | **Approved, waiting to merge** |
| 3 | Overview, Leads, Sources, Website, Tracking, tracking check, alerts | In review |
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

## Phase 2 decisions
- **Start flow:** `/start` (website) → `/start/{site}/install` (the line, platform guides incl. GTM, "Email this to my developer" as a plain mailto, live "Waiting for your tag…") → `/start/{site}/business` → `/start/{site}/connect` → Overview. Until setup is finished, `/` sends you back to it.
- **The business read starts as soon as the site is added** (while the owner installs the tag), not on the first heartbeat: the answers are ready by step 2. "Read my site again" re-runs it. Owner corrections ("Not right?") are kept across re-reads.
- **Reader:** homepage + up to 15 internal pages (services/contact/about/booking first), plain HTTP, own domain only, public IPs only, 1.5 MB and 8 s per page. Reads schema.org, call buttons, page text, scripts. Industry: Google category → schema.org type → words on the site; when two industries are close it says nothing instead of guessing. Claude refinement is added once `ANTHROPIC_API_KEY` is set.
- **Google Business Profile + competitors** use the Places API only when `GOOGLE_PLACES_API_KEY` is set (paid Google service: John's approval). Competitor counts are saved as shared city-level benchmarks.
- **Benchmarks:** ranges (p25–p75) with source + date, most local first (FSA → city → province → Canada). Imports are validated CSVs (`parseBenchmarkCsv`); bad rows are reported, never guessed. Network rates are computed nightly and only for groups of 5+ businesses.
- **Tracking score shows "—"** until the full tracking check (Phase 3). Problems the read can already see (duplicate tags, bookings finishing off-site) are listed.
- **Value of a new client:** real (CRM) > owner's number ("est. · your value") > local estimate ("est. · typical …"). Only real values, or estimates the owner approves, can ever be sent to ad platforms.

### Phase 2 data: PaidMedia.ca + Statistics Canada (loaded 2026-12-03)
- `scripts/paidmedia_import.py PLANNER.xlsx EXPLORER.xlsx OUT [--local]` turns the two PaidMedia.ca Drive sheets into benchmark CSV (validated by `parseBenchmarkCsv`, 0 errors).
- Loaded (18,383 rows, run with `--local`): Keyword Planner cost per click, monthly searches and busiest months for Canada, 10 provinces and 408 cities (17 Sigmere industries); StatCan 2021 Census households and median household income for Canada, provinces and 405 places; PaidMedia.ca Google cost per lead and value of a new client (estimates, shown with "~" and "est.").
- Rows without a data date are skipped (28 in the Explorer sheet), never guessed.
- Not loaded: StatCan business counts (by metro area, not "nearby"; Google Places covers competitors).
- Data files are not committed: this repo is public.

## Phase 3 decisions (Overview, Leads, Sources, Website, Tracking, alerts)
- Numbers come from SQL report functions (`report_overview`, `report_sources`, `report_website`, `check_stats`, `tag_activity`) that run as the signed-in user (security invoker), so RLS decides what each person sees. Counted leads = not spam, not test, not duplicate; booked = booked/showed/won.
- Booked and won show "—" (not 0) until at least one outcome is recorded. Owner "Won $" = real revenue; estimates show "~ est." with their label and are never added to real revenue.
- Cost per lead / per booked job use spend the owner types in Settings (pro-rated by day) until ad accounts connect in Phase 4. Missing spend shows "—" with how to unlock it.
- Tracking check v1 reads the site's HTML (same crawler as onboarding, read-only) plus what the tag has seen. Checks that need a real browser or Google Ads are "not checked yet" and don't count toward the score.
- "Send test lead" posts a marked test form through the real collect endpoint, waits for it to land, then removes the test visit (the lead stays as is_test proof, never counted).
- Alerts run hourly (`compute_alerts`): tag silent, leads down vs 4-week normal, spending with no leads, forms started but never sent, cost per booked job up 25%+; "tag removed" opens from the tracking check. In-app only until RESEND_API_KEY exists.
- Known gaps: headless phone/desktop check (needs CHECKER_SERVICE_URL), broken links, Google Ads/CRM legs of the test lead, truth gap and keywords (Phase 4), custom date ranges, alert emails, "Needs you" page and money ranking (Phase 5).
