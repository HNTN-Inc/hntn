# Sigmere build phases

One PR per phase, in order. Each gets a preview, a gap list, and John's OK before merge.

| Phase | Scope | Status |
|---|---|---|
| 0 | Foundations: monorepo, brand kit + tokens, schema `sigmere` + RLS, auth, error logging, Vercel projects + domains | **In review** |
| 1 | Tag + ingest | Next |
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
