# Sigmere API v1

Base URL: `https://app.sigmere.com/api/v1`. JSON in, JSON out. Times are ISO 8601 UTC. Money is in cents, in the site's currency.

This is the same API Hinton Ad uses. Agencies don't get private shortcuts: if something is missing here, it gets added here.

## Authentication

Send a token as a bearer:

```
Authorization: Bearer sgk_…
```

There are two kinds of token:

| Token | Starts with | Made by | Reaches |
|---|---|---|---|
| API key | `sgk_` | A workspace owner or admin, in **Settings → Developers** | That workspace. An **agency** key also reaches every client of the agency. |
| Connect token | `sgc_` | Your app, through [Connect](#connect-sigmere) after a business approves it | The workspace the business picked. |

Tokens are shown once. Sigmere keeps only a SHA-256 fingerprint, so a lost token can't be recovered: make a new one and revoke the old one. Never put a token in a browser or a mobile app; call the API from your server.

### Scopes

| Scope | Lets you |
|---|---|
| `read` | Read workspaces, sites, leads, sources and the accuracy scorecard |
| `write:outcomes` | Send back what happened to a lead (booked, showed, won, lost) |
| `write:clients` | Add client workspaces and sites (agency API keys only) |

### Limits and errors

600 requests a minute per token. Over that you get `429` with `retry-after: 60`.

Errors look like this:

```json
{ "error": { "code": "not_found", "message": "No site with that id for this key." } }
```

| Status | Code | Meaning |
|---|---|---|
| 400 | `bad_request` | Something in the request is wrong; the message says what |
| 401 | `unauthorized` | Missing, wrong or revoked token |
| 403 | `missing_scope`, `not_an_agency` | The token can't do this |
| 404 | `not_found`, `lead_not_found` | Not there, or not reachable with this token (Sigmere never says which) |
| 429 | `rate_limited` | Slow down |
| 500 | `server_error` | Our fault; retry later |

## What Sigmere never sends

No names, emails, phone numbers or messages from forms, and no passwords, card or health details (the tag never reads those). Your CRM already has the contact. To link a Sigmere lead to a CRM contact, use `sg_vid`: the tag puts it in a hidden field on every form (with consent), so it arrives in the CRM with the lead.

## Endpoints

### `GET /workspaces`

The workspaces the token reaches, with their sites.

```json
{ "data": [ { "id": "…", "name": "Neurologik Rehab", "kind": "business", "agency_id": "…", "created_at": "…",
              "sites": [ { "id": "…", "domain": "neurologikrehab.com" } ] } ] }
```

### `GET /sites` · `GET /sites/{site_id}`

Each site with its tag snippet, tag status and accuracy state. `?workspace_id=` narrows the list.

```json
{ "data": { "id": "…", "workspace_id": "…", "domain": "hntn.ca", "timezone": "America/Toronto", "currency": "CAD", "created_at": "…",
            "tag": { "status": "live", "last_seen_at": "…", "snippet": "<script async src=\"https://tag.sigmere.com/s/….js\"></script>" },
            "accuracy": { "state": "checking", "degraded_since": null } } }
```

`tag.status`: `waiting_for_tag`, `live`, `silent` (no data for 24 hours) or `paused`.
`accuracy.state`: `checking`, `accurate` or `degraded` (see [the scorecard](#get-sitessite_idscorecard)).

### `GET /sites/{site_id}/leads`

Leads, newest first.

| Parameter | |
|---|---|
| `since`, `until` | ISO date or time |
| `limit` | 1–200, default 50 |
| `cursor` | The `next_cursor` from the previous page |
| `include_test` | `true` to include `?sg_test=1` test leads |
| `include_spam` | `true` to include spam |

Duplicates are included with `duplicate_of` set; count only leads where it's `null`.

```json
{ "data": [ {
    "id": "…", "site_id": "…", "domain": "hntn.ca", "ts": "2026-12-04T02:41:48.769Z", "kind": "form",
    "sg_vid": "3y3t5d2l624i2l3k154s", "status": "new", "outcome_source": "none", "value_cents": null,
    "test": false, "spam": false, "duplicate_of": null, "fsa": "L6J",
    "source": { "channel": "google_ads", "platform": "google", "confidence": "confirmed", "campaign_id": "…", "keyword": "…", "click_id_type": "gclid", "utm": null } } ],
  "next_cursor": "…" }
```

`kind`: `form`, `call`, `booking`, `chat`, `other`. `status`: `new`, `booked`, `showed`, `won`, `lost`. `source.channel` is one of `google_ads`, `google_organic`, `google_maps`, `meta_paid`, `meta_organic`, `bing_ads`, `bing_organic`, `tiktok`, `linkedin`, `ai_assistant`, `email`, `referral`, `direct`, `other`.

### `GET /sites/{site_id}/sources`

Visits, leads, booked and won by channel for a period (`?from=&to=`, default the last 30 days, at most 400 days). Counts leave out test, spam and duplicate leads. `won_cents` counts only amounts that came from a CRM or the owner, never estimates.

```json
{ "data": { "site_id": "…", "from": "…", "to": "…", "currency": "CAD",
            "channels": [ { "channel": "google_ads", "visits": 412, "leads": 19, "booked": 7, "won": 3, "won_cents": 135000 } ],
            "ai_assistants": [ { "platform": "chatgpt", "visits": 4 } ],
            "spend_cents": { "google_ads": 182000 } } }
```

### `GET /sites/{site_id}/scorecard`

How sure Sigmere is that its numbers are right. It compares its own lead count with ground truth (CRM, the lead inbox, the owner's weekly count and test leads) every hour, over 14 days.

```json
{ "data": { "site_id": "…", "state": "checking", "degraded_since": null,
            "targets": { "captured": 0.95, "sourced": 0.9, "duplicates": 0.01, "spamThrough": 0.02, "testMaxAgeDays": 7, "window_days": 14, "min_ground_truth_leads": 5 },
            "latest": { "day": "2026-12-04", "met": null, "metrics": { "truth": 0, "captured": 0, "rates": { "captured": null, "sourced": null } } },
            "history": [ { "day": "2026-12-04", "state": "checking", "met": null } ],
            "missed_leads_open": 0,
            "last_test": { "ran_at": "…", "ok": true, "detail": "Test lead went end to end…" } } }
```

`met: null` means there isn't enough ground truth yet (fewer than 5 real leads in 14 days). That's "not known", not "failed".

### `POST /outcomes` (`write:outcomes`)

Tell Sigmere what happened to a lead. Say which lead with `lead_id`, `sg_vid`, `email` or `phone`. Email and phone are hashed on arrival and never stored.

```json
{ "site_id": "…", "sg_vid": "3y3t5d2l624i2l3k154s", "stage": "won", "value_cents": 45000, "at": "2026-12-05T15:00:00Z" }
```

`stage`: `booked`, `showed`, `won` or `lost`. `value_cents` only goes with `won`.

It follows the same rules as Sigmere's own CRM sync. A lead never moves backwards (won → booked is ignored), but `lost` can always be set. Repeats change nothing. If the business approved sending results to Google Ads, the next run (within 15 minutes) uploads it.

```json
{ "data": { "lead_id": "…", "stage": "won", "changed": true } }
```

`404 lead_not_found` means Sigmere has no matching lead. That is useful on its own: the scorecard's missed-lead log shows why it may have been missed.

### `POST /clients` (`write:clients`, agency API keys)

Add a client under the agency: a workspace and its site. Returns the site with its tag snippet. Each call makes a new client, so check `GET /sites` first.

```json
{ "name": "Neurologik Rehab", "website": "neurologikrehab.com" }
```

Returns `201` with the same shape as `GET /sites/{site_id}`.

## Connect Sigmere

Use this when a business that isn't your client in Sigmere wants to share its data with your app. Your own clients don't need it: an agency API key already covers them. It's the OAuth 2.0 authorization-code flow.

1. Register your app in **Settings → Developers → Your Connect apps**. You get a `client_id` (`sgi_…`) and a `client_secret` (`sgs_…`, shown once). Redirect addresses must be `https` (`http://localhost` is allowed for development) and are matched exactly.
2. Send the business to:

   ```
   https://app.sigmere.com/connect?client_id=sgi_…&redirect_uri=https://app.youragency.com/sigmere/callback&state=RANDOM&scope=read%20write:outcomes
   ```

   Optional PKCE: add `&code_challenge=…&code_challenge_method=S256`.
3. They sign in, pick a workspace they own or run, and press **Allow**. Sigmere sends them back to `redirect_uri?code=sgo_…&state=RANDOM`. If they press Cancel, you get `?error=access_denied&state=…`. Always check `state`.
4. Within 10 minutes, swap the code for a token from your server:

   ```
   POST /api/v1/oauth/token
   Content-Type: application/x-www-form-urlencoded

   grant_type=authorization_code&code=sgo_…&client_id=sgi_…&client_secret=sgs_…&redirect_uri=https://app.youragency.com/sigmere/callback[&code_verifier=…]
   ```

   ```json
   { "access_token": "sgc_…", "token_type": "Bearer", "scope": "read write:outcomes", "workspace_id": "…" }
   ```

The token doesn't expire. It stops working when the business disconnects your app (Settings → Developers), when you call `POST /api/v1/oauth/revoke` with it as the bearer, or when you remove the app. Codes work once.

## Webhooks

Add them in **Settings → Developers → Webhooks**. An endpoint gets events from its workspace. On an agency, that includes every client. If you tie it to a Connect app, it gets events from every business connected to that app.

| Event | When |
|---|---|
| `lead.created` | A new lead. Spam and duplicates are left out; test leads have `data.test: true`. |
| `lead.outcome` | A lead was booked, showed, won or lost (from a CRM, the owner, or the API). `data.via` says which API token sent it, if any. |
| `accuracy.changed` | A site moved between `checking`, `accurate` and `degraded`. |
| `tag.silent` | A site's tag sent nothing for 24 hours. |
| `ping` | Only from the **Send test** button. |

Each delivery is a `POST` with JSON. `data` for `lead.created` has the same shape as a lead from `GET /leads`:

```json
{ "id": "6c1e…", "type": "lead.created", "created_at": "…", "workspace_id": "…", "site_id": "…", "data": { "id": "…", "kind": "form", "sg_vid": "…", "source": { "channel": "google_ads" } } }
```

Deliveries are signed the [Standard Webhooks](https://www.standardwebhooks.com/) way (the same as Svix and Resend). The headers are `webhook-id`, `webhook-timestamp` and `webhook-signature: v1,<base64 HMAC-SHA256 of "id.timestamp.body">`, keyed with your `whsec_…` secret (base64 after the prefix). Check the signature and reject timestamps more than 5 minutes old:

```js
import crypto from "node:crypto";
export function verify(secret, headers, rawBody) {
  const id = headers["webhook-id"], ts = headers["webhook-timestamp"], sig = headers["webhook-signature"] ?? "";
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = crypto.createHmac("sha256", key).update(`${id}.${ts}.${rawBody}`).digest("base64");
  return sig.split(" ").some((p) => p.startsWith("v1,") && crypto.timingSafeEqual(Buffer.from(p.slice(3)), Buffer.from(expected)));
}
```

Answer with any `2xx` within 10 seconds. Anything else is retried after 1, 5, 30, 120, 360, 720 and 1,440 minutes, about 2 days in all, and then marked failed. Redirects aren't followed. `410 Gone` switches the endpoint off straight away. An endpoint where every delivery fails for 3 days is switched off too, and you can switch it back on in Developers. The same event can arrive twice, so use `id` (also the `webhook-id` header) to drop repeats.

Endpoints must be public `https` host names, not IP addresses or internal names.
