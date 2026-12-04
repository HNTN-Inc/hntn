# Direction update · Dec 3, 2026 (John)

**Read this before starting Phase 3.** It changes the order of the remaining phases in `docs/PHASES.md`. Phases 0–2 are unchanged.

> Note (Dec 4): Phases 3 and 4 shipped in the original order before this was merged. The table in §3 is kept as written; `docs/PHASES.md` has the order in effect (accuracy core = Phase 5, integration = Phase 6).

## 1. Accurate data is the product
Sigmere is only worth anything if its numbers are right. Screens, AI and integrations come second.

- **Build the accuracy core first,** then put screens and AI on top of it.
- **Prove accuracy, don't assume it.** Every workspace gets a daily **reconciliation**: Sigmere's counts compared with ground truth, and with what Google/Meta claim.
- **Every miss is a bug with a cause** (blocked script, form not seen, cross-domain break, call not tracked…). It gets logged with its cause and fixed in the engine, so it never happens again for anyone.

### Ground truth sources (in order of trust)
1. **CRM leads** — GHL / Hinton CRM contacts, read-only (the same connection Phase 5 uses for outcomes, pulled forward for lead counts only).
2. **Lead inbox** — a per-workspace forwarding address for form-notification emails, for businesses without a CRM.
3. **Owner count** — "About how many leads did you get last week?" (one tap, weekly), lowest trust.
4. **Test leads** — `?sg_test=1` leads, checked end to end (tag → Sigmere → CRM).

Google/Meta conversion counts are **comparison only** (the "truth gap"), never ground truth.

### Accuracy scorecard (per workspace, daily, 14-day rolling)
Proposed targets — John to confirm.

| Measure | Target |
|---|---|
| Ground-truth leads Sigmere captured | ≥ 95% |
| Captured leads with a matched source | ≥ 90% |
| Duplicate leads counted | < 1% |
| Spam/bot leads let through | < 2% |
| Test lead seen end to end | pass, at least weekly |
| Visits not measurable (blockers / no consent) | shown as a %, never hidden |

- **States:** `checking` (under 14 days or not enough ground truth) → `accurate` (all targets held 14 days) → `degraded` (a target missed; alert sent).
- **UI:** a workspace shows "Accurate ✓" only in `accurate`. Otherwise "Checking accuracy · 91% of leads captured so far", with the scorecard behind a click.
- **AI gate:** no AI action, Autopilot or conversion upload for a workspace that isn't `accurate` (or `degraded` for more than 48 h).
- **Missed-lead log:** every ground-truth lead Sigmere didn't capture is listed with its likely cause and a status (open / explained / fixed).

## 2. Built as an integration from day one
Hinton Ad (app.hintonad.com) will connect to Sigmere through an **integration**, exactly the way any outside agency would. Hinton Ad is **customer #1**, not a special case. No private shortcuts into the engine from Hinton apps.

- **Agency model:** agency workspace → client workspaces (`parent_workspace_id`, already in Phase 0) → one tag per client.
- **Public API v1** (read: workspaces, leads, sources, scorecard; write: outcomes), **API keys + OAuth-style "Connect Sigmere" flow**, **webhooks** (`lead.created`, `lead.outcome`, `accuracy.changed`, `tag.silent`).
- **White-label lives on the agency connection:** name ("Hinton Tag" / "Hinton AI"), logo, tag domain (`tag.hintonad.com`).
- **Gaps get fixed in Sigmere:** if Hinton Ad needs something the integration can't do, other agencies will too.
- **Deliverable:** `docs/AGENCY-ONBOARDING.md`, written from Hinton Ad's real setup (connect → install tag → verify accuracy → first report).
- The `tag.hintonad.com` switch-over is still a separate, later step John approves. `hinton-ad-app` stays untouched until then.

## 3. Revised phase order (replaces Phases 3–8 in PHASES.md)

| Phase | Scope |
|---|---|
| 3 | **Accuracy core:** reconciliation job, ground-truth sources (GHL read-only leads, lead inbox, owner count, test leads), scorecard + states, missed-lead log, tracking check, alerts (incl. accuracy drop). Screens: Overview, Leads, Sources, Website, Tracking — every number labelled with its accuracy state. |
| 4 | **Integration foundation:** agency workspaces in the UI, API keys, public API v1, Connect flow, webhooks, white-label per connection. Connect Hinton Ad as customer #1 on a test workspace + Neurologik. Write AGENCY-ONBOARDING.md. |
| 5 | Google Ads + money loop, GHL outcomes, owner outcome emails (uploads only for `accurate` workspaces). |
| 6 | Journeys, Map, Leaks, Needs you, Insights, Ask. |
| 7 | Fixes, A/B tests, AI actions, Autopilot, scorecards (all gated on accuracy). |
| 8 | Reports, sharing, public free check, sigmere.com launch, other agencies. |
| 9 | Meta CAPI, GBP, Clarity/GSC, first-party collection, call tracking, Stripe, data-driven attribution (later). |

## Proving ground
hintonad.com, hntn.ca and Neurologik first, checked by hand against their real leads, before any other client or agency. First case study: Neurologik.
