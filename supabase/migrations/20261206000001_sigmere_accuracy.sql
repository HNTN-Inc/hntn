-- Phase 5: the accuracy core (docs/DIRECTION.md). Ground truth in, reconciliation, the daily scorecard,
-- checking / accurate / degraded, the missed-lead log, and the gate on conversion uploads (and later AI).
-- No raw contact details are stored here: ground truth keeps only SHA-256 hashes and the visitor id.

-- ---------------------------------------------------------------------------
-- Ground-truth leads: CRM contacts, lead-inbox emails, test leads. (Owner counts are weekly totals, below.)
-- ---------------------------------------------------------------------------
create table if not exists sigmere.truth_leads (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  source text not null check (source in ('crm', 'inbox', 'test')),
  external_id text not null, -- CRM contact id, inbound email id, test visitor id
  ts timestamptz not null,
  kind text check (kind in ('form', 'call', 'booking', 'chat', 'other')),
  email_sha256 text,
  phone_sha256 text,
  sg_vid text,
  matched_lead_id uuid references sigmere.leads(id) on delete set null,
  match_method text check (match_method in ('sg_vid', 'email', 'phone', 'time')),
  same_as uuid references sigmere.truth_leads(id) on delete set null, -- the CRM row the same person's inbox email collapses into
  reconciled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (site_id, source, external_id)
);
create index if not exists truth_leads_site_ts on sigmere.truth_leads (site_id, ts desc);

-- Missed leads: a ground-truth lead Sigmere didn't count. Cause is Sigmere's best guess; people set the status.
create table if not exists sigmere.missed_leads (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  truth_lead_id uuid not null unique references sigmere.truth_leads(id) on delete cascade,
  ts timestamptz not null,
  cause text not null,
  status text not null default 'open' check (status in ('open', 'explained', 'fixed')),
  note text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists missed_leads_site on sigmere.missed_leads (site_id, ts desc);

-- One row per site per day: the 14-day rolling scorecard and the state it put the site in.
create table if not exists sigmere.accuracy_days (
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  day date not null,
  metrics jsonb not null,
  met boolean, -- null = not enough data
  state text not null check (state in ('checking', 'accurate', 'degraded')),
  computed_at timestamptz not null default now(),
  primary key (site_id, day)
);

-- The owner's weekly count ("How many leads from your website last week?"), one tap. Token stored hashed.
create table if not exists sigmere.owner_counts (
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  week_start date not null,
  sigmere_count int not null,
  said int check (said >= 0 and said < 10000),
  token_sha256 text not null unique,
  asked_at timestamptz,
  answered_at timestamptz,
  primary key (site_id, week_start)
);

-- Automatic and manual test leads: did one go end to end?
create table if not exists sigmere.accuracy_tests (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  ran_at timestamptz not null default now(),
  ok boolean not null,
  seconds numeric,
  detail text,
  trigger text not null default 'auto' check (trigger in ('auto', 'manual'))
);
create index if not exists accuracy_tests_site on sigmere.accuracy_tests (site_id, ran_at desc);

alter table sigmere.sites add column if not exists accuracy_state text not null default 'checking'
  check (accuracy_state in ('checking', 'accurate', 'degraded'));
alter table sigmere.sites add column if not exists accuracy_degraded_since timestamptz;
-- Lead inbox: <token>@<inbox domain>. The token is not a secret worth hashing: it only lets mail in.
alter table sigmere.sites add column if not exists inbox_token text unique;
alter table sigmere.sites add column if not exists inbox_last_at timestamptz;
alter table sigmere.sites add column if not exists inbox_confirm jsonb; -- latest forwarding-confirmation code/link, for the owner to click
-- The weekly owner-count email goes to a real inbox: off until turned on in Connections.
alter table sigmere.sites add column if not exists owner_counts_on boolean not null default false;

alter table sigmere.truth_leads enable row level security;
alter table sigmere.missed_leads enable row level security;
alter table sigmere.accuracy_days enable row level security;
alter table sigmere.owner_counts enable row level security;
alter table sigmere.accuracy_tests enable row level security;
create policy truth_leads_read on sigmere.truth_leads for select to authenticated using (sigmere.can_read_site(site_id));
create policy missed_leads_read on sigmere.missed_leads for select to authenticated using (sigmere.can_read_site(site_id));
create policy accuracy_days_read on sigmere.accuracy_days for select to authenticated using (sigmere.can_read_site(site_id));
create policy owner_counts_read on sigmere.owner_counts for select to authenticated using (sigmere.can_read_site(site_id));
create policy accuracy_tests_read on sigmere.accuracy_tests for select to authenticated using (sigmere.can_read_site(site_id));

-- People only change a missed lead's status and note; everything else is system-written.
create or replace function sigmere.set_missed_status(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = sigmere, pg_temp as $$
declare s uuid;
begin
  select site_id into s from sigmere.missed_leads where id = p_id;
  if s is null or not coalesce(sigmere.can_edit_site(s), false) then raise exception 'not allowed'; end if;
  if p_status not in ('open', 'explained', 'fixed') then raise exception 'bad status'; end if;
  update sigmere.missed_leads set status = p_status, note = left(p_note, 500), updated_by = auth.uid(), updated_at = now() where id = p_id;
end $$;
revoke all on function sigmere.set_missed_status(uuid, text, text) from public, anon;
grant execute on function sigmere.set_missed_status(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- What reconciliation needs. Service role only.
-- ---------------------------------------------------------------------------
create or replace function sigmere.accuracy_leads(p_site uuid, p_since timestamptz)
returns table (
  id uuid, ts timestamptz, kind sigmere.lead_kind, visitor_id text, email_sha256 text, phone_sha256 text,
  is_test boolean, is_spam boolean, spam_reason text, dedupe_of uuid, channel text
) language sql stable security definer set search_path = sigmere, pg_temp as $$
  select l.id, l.ts, l.kind, l.visitor_id, v.identity_hashes->>'email_sha256', v.identity_hashes->>'phone_sha256',
         l.is_test, l.is_spam, l.spam_reason, l.dedupe_of, src.channel::text
    from sigmere.leads l
    left join sigmere.visitors v on v.site_id = l.site_id and v.id = l.visitor_id
    left join sigmere.touches t on t.id = l.last_touch_id
    left join sigmere.sources src on src.id = t.source_id
   where l.site_id = p_site and l.ts >= p_since;
$$;

-- Sessions in the window, and how many the visitor refused tracking for (shown, never hidden).
create or replace function sigmere.accuracy_sessions(p_site uuid, p_since timestamptz)
returns jsonb language sql stable security definer set search_path = sigmere, pg_temp as $$
  select jsonb_build_object('sessions', count(*), 'unmeasurable', count(*) filter (where consent_state = 'denied'))
    from (select distinct on (session_id) session_id, consent_state from sigmere.events
           where site_id = p_site and ts >= p_since and type = 'pageview' order by session_id, ts) e;
$$;

-- For a missed lead: was the tag live, does Sigmere know this visitor, did it see them touch a form?
create or replace function sigmere.miss_context(p_site uuid, p_sg_vid text, p_ts timestamptz)
returns jsonb language sql stable security definer set search_path = sigmere, pg_temp as $$
  select jsonb_build_object(
    'tag_live_at', exists (select 1 from sigmere.events where site_id = p_site and ts <= p_ts and ts > p_ts - interval '30 days'),
    'visitor_seen', p_sg_vid is not null and exists (select 1 from sigmere.visitors where site_id = p_site and id = p_sg_vid),
    'form_events', p_sg_vid is not null and exists (
        select 1 from sigmere.events where site_id = p_site and visitor_id = p_sg_vid and type in ('form_start', 'form_field_exit', 'form_submit')
           and ts between p_ts - interval '1 day' and p_ts + interval '1 hour'),
    'consent_denied', p_sg_vid is not null and exists (
        select 1 from sigmere.events where site_id = p_site and visitor_id = p_sg_vid and consent_state = 'denied'
           and ts between p_ts - interval '1 day' and p_ts + interval '1 hour')
  );
$$;

-- The gate (DIRECTION.md): conversion uploads, AI actions and Autopilot only on an accurate workspace,
-- or one degraded for under 48 hours.
create or replace function sigmere.accuracy_gate(p_site uuid)
returns boolean language sql stable security definer set search_path = sigmere, pg_temp as $$
  select coalesce((select accuracy_state = 'accurate'
                       or (accuracy_state = 'degraded' and accuracy_degraded_since > now() - interval '48 hours')
                     from sigmere.sites where id = p_site), false);
$$;

revoke all on function sigmere.accuracy_leads(uuid, timestamptz), sigmere.accuracy_sessions(uuid, timestamptz),
  sigmere.miss_context(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function sigmere.accuracy_leads(uuid, timestamptz), sigmere.accuracy_sessions(uuid, timestamptz),
  sigmere.miss_context(uuid, text, timestamptz) to service_role;
-- service role only: a signed-in user must not learn another business's state by guessing a site id
revoke all on function sigmere.accuracy_gate(uuid) from public, anon, authenticated;
grant execute on function sigmere.accuracy_gate(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Schedule: hourly, pg_cron asks the app to pull ground truth, reconcile and score (pg_net + Vault secret).
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net')
     and exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_extension where extname = 'supabase_vault') then
    perform cron.schedule('sigmere-accuracy', '25 * * * *', $job$
      select net.http_post(
        url := 'https://app.sigmere.com/api/jobs/accuracy',
        headers := jsonb_build_object('authorization', 'Bearer ' || sigmere.cron_secret(), 'content-type', 'application/json'),
        body := '{}'::jsonb,
        timeout_milliseconds := 55000)
    $job$);
  end if;
end $$;
