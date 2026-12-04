# hntn

HNTN Inc. monorepo (Turborepo + pnpm). First product: **Sigmere**, HNTN's tracking, analytics and AI platform.
Inside HNTN products the same engine is white-labelled as **Hinton Tag** and **Hinton AI**.

> One tag. Accurate numbers. Fixes that pay for themselves. From ad click to booked job.

## Layout

| Path | What | Domain |
|---|---|---|
| `apps/sigmere-web` | Marketing site + free tracking check | sigmere.com |
| `apps/sigmere-app` | The signed-in app | app.sigmere.com |
| `apps/sigmere-tag` | Tag script, `/c` collect, `/hb` heartbeat, `/f` fix config | tag.sigmere.com |
| `packages/sigmere` | The engine (ingest, sources, attribution, benchmarks, insights, AI, connectors, fixes) | |
| `packages/sigmere-ui` | Components on the brand tokens + the honesty formatters ("—", "~ est.") | |
| `packages/sigmere-brand` | Brand kit v1.0. Never redraw the logo. | |
| `packages/core` | Shared HNTN auth, env, logging, white-label config | |
| `supabase/migrations` | Schema `sigmere`. Migrations only. RLS on every table. | |

## Run it

```bash
pnpm install
cp .env.example apps/sigmere-app/.env.local   # fill in the Supabase values
pnpm dev                                      # web :3000, app :3001, tag :3002
pnpm turbo run build typecheck test
PGHOST=… PGUSER=… ./scripts/test-db.sh        # migrations + RLS tests on any Postgres 15+
```

## Ground rules

- Don't touch `HNTN-Inc/hinton-ad-app` or anything live on hintonad.com. `tag.hintonad.com` stays where it is.
- Real numbers only: missing → "—" + what unlocks it; estimates → "~" + "est." + source; sample data only in demo mode, labelled "Example".
- Nothing changes an ad account or a live website without approval. Every change is logged with before/after and can be undone.
- Sigmere is strictly data plus website fixes. No CRM features.
- Secrets only in server env / Supabase secrets.

See `docs/PHASES.md` for build status, and **`docs/DIRECTION.md` (Dec 3, 2026) for the current priorities and the revised order of Phases 3+: accuracy first, integration from day one.**
