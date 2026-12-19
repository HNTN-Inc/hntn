# Sigmere build phases

One PR per phase, in order. Each gets a preview, a gap list, and John's OK before merge.

| Phase | Scope | Status |
|---|---|---|
| 0 | Foundations: monorepo, brand kit + tokens, schema `sigmere` + RLS, auth, error logging, Vercel projects + domains | Merged |
| 1 | Tag + ingest | Merged |
| 2 | Onboarding, auto-detect, benchmarks v1 | Merged |
| 3 | Overview, Leads, Sources, Website, Tracking, tracking check, alerts | Merged |
| 4 | Google Ads + money loop, GHL outcomes, owner outcome emails | Merged |
| 5 | **Accuracy core** (docs/DIRECTION.md §1): daily reconciliation against ground truth (GHL leads read-only, lead inbox, owner count, test leads), accuracy scorecard + states, missed-lead log, accuracy-drop alert, every number labelled with its accuracy state, conversion uploads and AI gated on `accurate` | Merged |
| 6 | Integration foundation (DIRECTION.md §2): agency workspaces in the UI, API keys, public API v1, Connect flow, webhooks, white-label per connection; Hinton Ad as customer #1; AGENCY-ONBOARDING.md | In review |
| 7 | Journeys, Map, Leaks, Needs you, Insights, Ask | |
| 8 | Fixes, A/B tests, AI actions, Autopilot, scorecards (all gated on accuracy) | |
| 9 | Reports, sharing, public free check, sigmere.com launch, other agencies | |
| 10 | Meta CAPI, GBP, Clarity/GSC, first-party collection, call tracking, Stripe, data-driven attribution | Later |

Order changed on Dec 4, 2026 when docs/DIRECTION.md merged. Phases 3 and 4 had already shipped in the original order, so the direction's accuracy core and integration foundation become Phases 5 and 6, and everything after moves down two.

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

## Phase 4 decisions (Google Ads + the money loop, outcomes in)
- **Google Ads over REST, no SDK** (`packages/sigmere/src/google-ads.ts`). API version is one env var, `GOOGLE_ADS_API_VERSION` (default `v26`). Each account remembers which manager account (MCC) reaches it; `GOOGLE_ADS_LOGIN_CUSTOMER_ID` is only the default.
- **Tokens never touch a table row or the browser.** Refresh tokens and GHL tokens go into Supabase Vault, named by connection id (`store_connection_secret` / `read_connection_secret`, service role only). `token_ref` just names the secret.
- **What connecting does:** sign-in gives read access only. Picking the account is read-only. Three things each need an explicit owner click, are logged in `changes` with before/after, and can be undone: creating the *Sigmere · Lead / Booked / Won* conversion actions + turning uploads on ("Stop sending" undoes), turning on auto-tagging, disconnecting.
- **Sync (every 15 min, pg_cron → pg_net → `/api/jobs/loop`):** campaign spend by day, spend by postal area (FSA), search terms, and `click_view` (gclid → campaign / ad group / keyword / area), which fills keyword + campaign on the visit sources. The first sync pulls 90 days; later ones the last 3. The job's shared secret is created inside Vault and read back by the app with the service role, so there's no extra env var.
- **Synced spend replaces typed spend** for that platform in every cost figure (`spend_in_range`).
- **Uploads** (`packages/sigmere/src/loop.ts`, pure + tested):
  - Never sent: test leads, spam, or duplicates. If one was already sent, it's retracted.
  - Matching: by click id (gclid/gbraid/wbraid within 90 days) first. Otherwise enhanced conversions with the SHA-256 email/phone, never when the visitor refused consent. With nothing to match, the lead is skipped and the reason stored.
  - Values: the owner's or the CRM's amount is real and gets sent. Estimates go only if the owner approved estimates.
  - Each stage is sent once (order id `lead:stage`). A changed won amount is restated. A booked/won job later lost is retracted.
  - Whole-request failures are retried next run. Rows Google rejects are kept, with Google's reason.
- **Loop health** (Tracking): match rate, uploads accepted, typical outcome → Google time (goal < 60 min), Google's rejection reasons. A `loop_slipping` alert opens when uploads fail or wait over an hour. The tracking check now scores "results sent back" and "match rate".
- **Sources:**
  - Truth gap: Google's conversions vs real leads vs booked, with the likely reason.
  - Keywords: spend, clicks, Google conversions, real leads, booked.
  - Search terms that cost money with no conversions, marked as block candidates. One-tap blocking comes in Phase 6.
- **GoHighLevel** uses a Private Integration token plus location id, pasted by the owner. No marketplace app, so `GHL_CLIENT_ID`/`SECRET` aren't needed.
  - It reads opportunities only. Won (with amount), lost/abandoned, and booked-like stage names become outcomes.
  - Matching: the `sg_vid` custom field first, then email/phone hash.
  - Stages never move backwards except to lost. Sigmere never messages leads.
- **One-tap owner emails** (Resend) are **off by default**; the owner turns them on in Connections.
  - Asks go out at 1, 3 and 14 days. After 21 days unanswered, the lead becomes "unknown".
  - Skipped when a CRM is connected.
  - Links open a page that changes nothing until the owner presses Save, because mail scanners open links. Tokens are stored hashed.
- **Known gaps:**
  - Nothing tested against a live Google Ads account yet. Neurologik (846-616-9301) waits for John's OK, read-only first.
  - GHL appointments (only opportunity stages are read).
  - Meta CAPI is Phase 8.
  - No per-lead "sent to Google" badge on the lead page.
  - Search-term blocking (Phase 6).
  - SMS asks are for later.

## Phase 5 decisions (accuracy core)
- **Ground truth, in order of trust:** CRM (GoHighLevel contacts, read-only, website-sourced only: attribution URL on the site, or a form / survey / calendar / chat medium; hand-typed, imported, phone and Facebook lead-form contacts are left out), the lead inbox (form notification emails), the owner's weekly count, and Sigmere's own test leads. Google and Meta counts are comparison only.
- **Nothing raw is kept.** CRM contacts and inbox emails are reduced to SHA-256 hashes of email/phone plus the `sg_vid` the tag adds to forms. The email body is fetched from Resend, parsed, and dropped.
- **Matching** (engine `accuracy.ts`, tested): sg_vid → email hash → phone hash within −2 d/+1 d; only with no identity at all, a single unclaimed form lead within 10 min. A CRM contact and an inbox email for the same person within a day count once (CRM kept). A match to a lead Sigmere threw out as spam, or merged into nothing, is still a miss.
- **Scorecard** (14-day rolling, daily row in `accuracy_days`, refreshed hourly): captured ≥95%, sourced ≥90%, duplicates <1%, spam let through <2% (leads the owner marked spam afterwards), test lead end to end within 7 days, unmeasurable visits (refused tracking) shown as a %. Fewer than 5 ground-truth leads = "—" (not enough to judge), never a pass. With no CRM or inbox, the owner's weekly totals stand in (counting more than they said isn't extra credit).
- **States:** `accurate` only after every target held 14 days in a row; a miss after that is `degraded` (alert `accuracy_degraded`), which stays until 14 days are held again; everything else is `checking`. The badge never says "Accurate" otherwise.
- **Gate:** `sigmere.accuracy_gate()` = accurate, or degraded under 48 h. The money loop holds new uploads and restatements while it's closed; retracting junk already sent still happens. AI actions and Autopilot (Phase 8) use the same gate.
- **Missed-lead log:** each settled (2 h) ground-truth lead not counted gets a likely cause (tag not on the site yet, call not tracked, visit not seen, form not seen, send not captured, marked spam by mistake, merged by mistake) and a status people set (open / explained / fixed) through `set_missed_status` (editors only).
- **Weekly test lead:** automatic once a week for live sites (same run as the button), recorded in `accuracy_tests`.
- **Owner emails stay off by default** (weekly count, like the outcome questions): they go to real inboxes.
- **New settings:** `SIGMERE_INBOX_DOMAIN` (receiving domain added in Resend, e.g. `in.sigmere.com`; its MX value is copied from the Resend dashboard) and `RESEND_WEBHOOK_SECRET` (the `email.received` webhook → `/api/inbound/resend`). Without them the inbox card says it isn't switched on; everything else works.
- **Job:** pg_cron `sigmere-accuracy` hourly at :25 → `/api/jobs/accuracy` (same Vault bearer secret as the loop).
- **Lead inbox for businesses without a CRM:** after merge, Resend's API key on sigmere-app must be able to read received email (a sending-only key can't). Neurologik isn't in GoHighLevel (it books through Jane App), so its ground truth is the lead inbox on its Squarespace forms.

## Phase 6 decisions (integration foundation)
- **Hinton Ad is customer #1 and uses only the public pieces:** agency workspace, API key, webhooks, white-label. No private route into the engine. `hinton-ad-app` and `tag.hintonad.com` are untouched.
- **Agencies:** `workspaces.parent_workspace_id` (Phase 0) is now used in the UI (`/agency`, All clients). A business joins an agency only if its owner and an agency admin agree (`attach_to_agency`). The owner can always leave (Settings → Agency). An agency can let a client go only once the client has an owner of its own, so data is never left with nobody. Agencies can't be clients. Raw updates to a workspace can change only its name; agency links, kind and white-label go through checked functions.
- **API v1** (`/api/v1`, docs/API.md): read workspaces, sites (with tag snippet), leads (keyset paging), sources, scorecard; write outcomes; agency keys can add clients. 600 requests/minute per token. Unknown or unreachable ids are `404`, never `403`, so ids can't be probed. **No contact details over the API or webhooks:** CRMs already have them; `sg_vid` joins the two.
- **Tokens:** `sgk_` API keys (workspace admins), `sgc_` Connect tokens. Shown once, stored as SHA-256, revocable. An agency key reaches its clients.
- **Outcomes through the API** follow CRM-sync rules: never backwards (lost always allowed), repeats are no-ops, recorded with `outcomes.via = api:<key prefix>`. They feed the money loop the same way.
- **Connect Sigmere:** OAuth 2.0 authorization code, optional PKCE S256, exact redirect match, 10-minute single-use codes. Bad app ids or redirects show an error page and are never redirected. Tokens don't expire; they're revoked by the business (Developers → Disconnect), the app (`/oauth/revoke`) or removing the app.
- **Webhooks:** `lead.created`, `lead.outcome`, `accuracy.changed`, `tag.silent`, queued by database triggers. The triggers can never block a lead from being saved: a failure is written to `error_log` instead. Signed the Standard Webhooks way, with the secret in Vault. Sent by `/api/jobs/webhooks` (pg_cron every minute, and only when something is due). Retried for about 2 days, never following redirects. `410` switches an endpoint off, and so does failing for 3 days. Endpoints must be public https host names. Deliveries are kept 30 days.
- **White-label lives on the agency** (`workspaces.white_label`): name, product names, logo, accent colour, tag domain. It's off until the agency switches it on. When on, the agency's clients see the agency's mark in the app. The tag domain is used in snippets only once `tag_domain_verified` is set, which no user can set: that's the separate, approved switch-over step.
- **Not in this phase:** emailing install steps to a client's developer, per-client roles and client view-only links (reports phase), cost per booked job and the local benchmark per client on All clients (reports phase), managing webhooks through the API.
- **Jobs:** pg_cron `sigmere-webhooks` (every minute, calls the app only when deliveries are due) and `sigmere-webhooks-prune` (daily).


## v2 refinements, batch 1–2 (menu, filters, domains)
Source: the v2 plan pack (kickoff, master plan v2.7, refinement spec) and the "v2 · Journey Map refinements" canvas.

- **Menu 13 → 6 (+2).** Overview · Journey Map · Customers · Fix list · Sources · Site health, then Reports and Settings below a divider. Dark sidebar per the canvas: site switcher on top, tag status + consent % at the bottom, badges on Fix list (to-dos) and Site health (open problems). Phones get 4 items + More. Ask is a box in the top bar (its page stays at `/ask`).
- **Old routes redirect** (next.config.mjs, query kept): `/leads` → `/customers`, `/leads/:id` → `/customers/:id`, `/journeys` → `/journey-map`, `/needs-you` and `/leaks` → `/fix-list?tab=todo`, `/fixes` → `?tab=live`, `/ai-changes` → `?tab=history`, `/map` → `/sources?tab=map`, `/website` and `/tracking` → `/site-health?tab=…`.
- **Existing pages kept, moved under tabs.** Website and Tracking render unchanged inside Site health. Sources' cards are split across Channels / Campaigns / Search terms. Leads is Customers (same table; its own Source dropdown gave way to the global filters).
- **One filter builder.** URL state `?range=&from=&to=&cmp=1&q=&site=&plat=&camp=&kw=&dev=&lp=&area=&vis=` (old `?compare=1` still read). `@hntn/sigmere/filters` parses and serialises; `sigmere.f_match` / `f_sessions` / `f_leads` / `spend_f` apply it in the database; every report RPC takes the same `p_f`. Leads take their source from the last touch (as before) and page, device, website and visitor from the visit they happened in; area prefers the lead's own postal code. Leads with no visit (CRM, typed in) count only when no filter is set.
- **Spend can't be split** by page, device, visitor, keyword, area or website. Widgets say so; Overview's cost tiles show "—" with the reason instead of dividing all spend by a filtered count.
- **Saved views** (`saved_views`): your own plus views a teammate shared; only filter params are stored, normalised, so they reapply exactly.
- **Hostname on every event** (`events.hostname`) and the landing host + approximate area on each visit. The Website filter shows when visits come from 2+ hostnames.
- **Unverified domains.** The tag service queues hostnames that aren't allowed (`unverified_domains`, max 50 per site) and still counts nothing from them. Settings › Tag lists allowed domains and the queue (Add it / Ignore). Visitor cookie: already on the root domain; other root domains use `sg_vid` link decoration. `tag.hintonad.com` is untouched.
- **New colour tokens** for the dark sidebar (`night-2`, `night-line`, `night-muted`, `night-text`, `badge`, `line-strong`), taken from the canvas.

## v2 refinements, batch 3–4: page types and Journey Map

- **Page types (master plan §3.10).** Detected automatically, in this order:
  1. the page's CMS template (body class)
  2. its URL (`sigmere.page_type_auto` and `pages.ts` share one fixture list, `supabase/tests/page_types.json`)
  3. its content (schema.org types, prices, forms)
  4. behaviour (where 40%+ of form starts happen)

  The owner corrects a type in Site health › Website › Page types. Corrections are kept, and the nightly job (`/api/jobs/page-types`, pg_cron 05:35) never overwrites them. "—" only for pages nothing could classify.
- **Journey Map › Drop-off.**
  - `report_dropoff` groups visitors by the stages they reached and by device, with the evidence for each reason. `journey.ts` turns that into stages, drops, reasons and money.
  - Each stage counts everyone who got at least that far, so each stage = previous − lost.
  - A stage that needs a page type nobody visited is left out and named, not shown as a 100% drop.
  - Reasons are tag-only until Google Ads is connected. They show at 30+ visitors per step. "Not lost, just slower" (back within 7 days, or called) isn't counted in dollars.
  - Money uses the leak formula: (normal − actual) × entering × later-step rates × customer value.
    - "Normal" is your own median from earlier months (3+ months with 30+ people), else a network (5+ businesses), PaidMedia or public benchmark.
    - No normal or no value → no dollars, the count only.
- **Go deeper:**
  - compare
  - 6-month trend with change-log notes
  - the dollar math in one line
  - local market (benchmarks or "—" with what unlocks it)
  - ask
- **Common paths and Who gets credit:** customers' channels in order, from `report_paths`.
- **API:** `GET /api/sites/:id/journey-map/dropoff?{filters}`, `GET /api/sites/:id/journey-map/deep?stage=&{filters}`.
- **Not yet:**
  - Pro gating: there are no plans in the app yet, so Go deeper is open.
  - Google Ads reasons (ad/page match, wrong searches, location report).
  - "See all N" on the Customers "Dropped off" tab (batch 5).

## v2 refinements, batch 5: customers, Overview, Sources, Area map, Fix list

- **Customers.** Tabs: All · Paid · Booked · Waiting · Dropped off (counts from `customer_counts`).
  - Columns: who, Journey Map chips, "Started by → closed by", status, value.
  - "Dropped off" (`report_dropped`): visitors who started a form, a booking or checkout and didn't become a lead within 7 days. They stay anonymous ("Visitor #id").
  - **Add an offline customer** (`add_offline_customer`): walk-in, referral, repeat, phone or other. No call tracking numbers.
  - Export CSV holds journeys and outcomes only, with no names, emails or phones.
- **Customer journey** (`/customers/:lead`, or `/customers/v-:visitor` for anonymous visitors):
  - a story sentence and a timeline of visits
  - per-visit page times and a leak insight linking to the same drop for everyone
  - who gets credit and how common the path is
  - Health-sensitive industries show generic page names next to a person's name.
- **Overview.** Three new cards:
  - "Lost to drop-off"
  - a mini drop-off chart with the costliest step and "Preview the fix"
  - the latest customers
- **Sources › Campaigns.** Per campaign (`report_campaigns`): spend, what the platform says, real customers (booked, or real leads until outcomes are marked), cost each, the biggest drop-off, and "Why isn't it converting? →".
- **Sources › Area map** (`report_areas` + `areas.ts`). Each postal area (FSA) gets one action:
  - Cut: over $150/30 days and no customers
  - Reduce: spend share − customer share over +3 pts
  - Boost: under −3 pts with a customer
  - Hold: otherwise
  - Untapped: no spend, 30+ visits

  Areas under 30 visits don't get Reduce or Boost. Other details:
  - Waste banner, a metric switch, an area panel (facts, share bars, the area's drop-off, StatCan and benchmark context or "—"), the All areas table and CSV.
  - "Shift the budget (preview)" drafts a recommendation in the Fix list. It never edits the ad account.
  - Map shapes: MapLibre on a plain background (no paid tiles). When `fsa_boundaries` has no shape, areas show as tiles, which are also the keyboard and screen-reader way in.
- **Fix list.** Drop-offs, drafted recommendations, alerts and tracking problems, in one list. Critical first, then ~$/month, then people lost.
- **API:** `GET /api/sites/:id/areas?{filters}[&format=csv]`, `GET /api/sites/:id/areas/:fsa`, `GET /api/sites/:id/customers/export?tab=`.
- **Not yet:**
  - FSA shapes and households/income: needs the free Statistics Canada FSA boundary file, loaded into `fsa_boundaries`. Their site blocks automated download, so it has to be downloaded by hand.
  - "People looking" per area: needs Keyword Planner.
  - Drive time.
  - US ZIP codes.
  - Pro gating.

## v2 refinements, batch 6: Fix list decisions, Area map shapes, overflow

- **Fix list › recommendation preview** (`/fix-list/rec/:id`):
  - shows what's at stake, what would change (one row per area) and the period
  - Approve, Snooze 30 days or Skip; Undo reopens it
  - Each decision is logged in History.
  - Approving never edits an ad account. Approved items wait in "Approved, not applied yet" until someone applies them in Google Ads, or until AI changes exist, with one more check.
- **Area map shapes:** `scripts/load-fsa-boundaries.mjs` loads the Statistics Canada FSA boundary file:
  1. Download it by hand.
  2. Convert it with `npx mapshaper … -proj wgs84 -simplify 8%`.
  3. Run the script with the service key in the shell only.

  The script refuses coordinates that aren't in longitude/latitude.
- **Overflow:** All areas and Campaigns show 25 rows, then "Show all N". The selected area always stays visible.
- **Contrast:** every area tile and metric shade passes 4.5:1 (the darkest-but-one shade was darkened).

## Applying approved Area map changes in Google Ads

The flow, on the recommendation page (`/fix-list/rec/:id`), for a workspace owner or admin only:
1. Approve.
2. **Check with Google.** The exact operations go to Google with `validateOnly`, which changes nothing. The plan's fingerprint is saved.
3. Tick "I want to change my live Google Ads account now".
4. **Apply N changes.** It runs only if the check passed within the last 30 minutes and the account still gives the same fingerprint. All operations go through or none do. A double click can't apply twice.
5. **Undo in Google Ads.** Removes exactly the exclusions that were added and restores the old bid adjustments.

What gets applied (`packages/sigmere/src/ads-apply.ts`, tested):
- Cut → the postal area is added as an **excluded** location on each campaign that spent there. This only narrows who sees the ads.
- Reduce / Boost → the bid adjustment changes, only with manual CPC bidding and only on a postal area the campaign already targets on its own. Smart Bidding ignores these adjustments, so those are skipped with the reason.
- Untapped → never applied. Adding a location widens targeting.
- At most 50 operations per apply.

Each apply and undo is logged in History (`changes.kind = google_ads_locations`) with the Google resource names.

## Bookings (booking tools like Jane)

- **Booking clicks as leads** (opt-in per site, Connections → Bookings). A click through to an outside booking tool becomes a lead with `is_soft = true` (one per visitor per day), shown as "Booking click (not confirmed)". Made by `sigmere.promote_booking_clicks()` every 15 minutes (pg_cron `sigmere-booking-clicks`); switching on backfills 90 days, switching off removes the ones without an outcome. Soft leads are never sent to Google Ads (`loop_candidates`), and never count in accuracy checks or network benchmarks.
- **Confirmed bookings from Google Analytics 4** (Connections → Bookings). Read-only Google sign-in (`analytics.readonly`, same OAuth client as Google Ads), pick the property, pick the event that means a finished booking (suggested from the last 90 days of event names). Synced every 3 hours into `ga4_bookings_daily` (counts by day and session source/medium/campaign; nothing personal). Shown on Overview as "Confirmed bookings", with cost per Google Ads booking when Google Ads is connected.
- Needs, once, in Google Cloud: the **Google Analytics Data API** and **Google Analytics Admin API** enabled on the project that owns `GOOGLE_OAUTH_CLIENT_ID`, the `analytics.readonly` scope on the OAuth consent screen, and `https://app.sigmere.com/api/google-analytics/callback` as an authorized redirect URI.
- For bookings to be credited to the right source, the booking tool must report to the **same GA4 property** as the website, with cross-domain measurement on (GA4 → Data streams → Configure tag settings → Configure your domains: add the website and the booking domain).

## Meta ad spend, read-only (Dec 19 2026, John via MEI issue #366: "We now have access to Meta. Can you make sure sigmere has access to that")
- Connections gets a Meta card (it was a "Later" lock). An owner/admin picks which Meta ad account runs ads for the site, from the accounts Sigmere's Meta access reaches.
- Access is HNTN's Business Manager system user token (`META_ADS_TOKEN`, `ads_read`) as a server setting in Vercel, the same kind Hinton Ad uses. No token is stored per site. With `META_APP_SECRET` set, every call carries `appsecret_proof`. An outside customer linking their own Meta login needs Facebook Login and Meta App Review, which is not built here.
- The 15-minute loop reads spend, impressions, clicks and Meta's own result count per campaign per day for the last 30 days (at most every 3 hours) into `ad_spend_daily` with platform `meta`. That table already had a platform column, so there's no database change. The existing reports already map `meta` to "Facebook & Instagram ads".
- Read-only. Nothing in the ad account changes. Meta CAPI (sending results back) is still a later phase and will ask first, like Google.
- Code: `packages/sigmere/src/meta-ads.ts` (+ tests), `apps/sigmere-app/src/lib/loop/meta.ts`, `lib/loop/job.ts`, `[site]/connections/*`.
