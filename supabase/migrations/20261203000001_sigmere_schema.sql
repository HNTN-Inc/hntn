-- Sigmere v1 · Phase 0 · schema `sigmere`
-- Everything lives in schema `sigmere`. Row-level security on every table:
-- users see only workspaces they belong to. The tag ingest path and jobs use the
-- service role (which bypasses RLS) and never run on behalf of a user.

create schema if not exists sigmere;
grant usage on schema sigmere to authenticated, service_role;
alter default privileges in schema sigmere grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema sigmere grant all on tables to service_role;
alter default privileges in schema sigmere grant usage, select on sequences to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type sigmere.workspace_kind as enum ('business', 'agency');
create type sigmere.member_role as enum ('owner', 'admin', 'member', 'client_viewer');
create type sigmere.value_source as enum ('crm', 'owner', 'local_estimate');
create type sigmere.channel as enum (
  'google_ads', 'google_organic', 'google_maps', 'meta_paid', 'meta_organic', 'bing_ads', 'bing_organic',
  'tiktok', 'linkedin', 'ai_assistant', 'email', 'referral', 'direct', 'other'
);
create type sigmere.confidence as enum ('confirmed', 'probable', 'unknown');
create type sigmere.event_type as enum (
  'pageview', 'scroll', 'click_outbound', 'tel_tap', 'mailto_tap', 'sms_tap', 'whatsapp_tap',
  'form_start', 'form_field_exit', 'form_submit', 'booking_click', 'booking_confirm',
  'rage_click', 'dead_click', 'js_error', 'web_vital', 'heartbeat', 'custom'
);
create type sigmere.lead_kind as enum ('call', 'form', 'booking', 'chat', 'other');
create type sigmere.lead_status as enum ('new', 'booked', 'showed', 'won', 'lost', 'unknown');
create type sigmere.outcome_source as enum ('crm', 'owner', 'none');
create type sigmere.outcome_stage as enum ('qualified', 'booked', 'showed', 'won', 'lost', 'refund', 'cancel');
create type sigmere.fix_status as enum ('draft', 'preview', 'live', 'paused', 'undone');
create type sigmere.change_actor as enum ('user', 'autopilot', 'sigmere_ai');
create type sigmere.verdict as enum ('helped', 'hurt', 'neutral', 'too_early');
create type sigmere.match_type as enum ('click_id', 'enhanced', 'none');
create type sigmere.geo_level as enum ('city', 'region', 'country', 'fsa');

-- ---------------------------------------------------------------------------
-- Accounts and sites
-- ---------------------------------------------------------------------------
create table sigmere.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind sigmere.workspace_kind not null default 'business',
  -- {name, logo_url, tag_domain, product_names:{tag, ai, app}, colors}
  white_label jsonb not null default '{}'::jsonb,
  -- an agency workspace can manage client workspaces
  parent_workspace_id uuid references sigmere.workspaces(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table sigmere.members (
  workspace_id uuid not null references sigmere.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role sigmere.member_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index on sigmere.members (user_id);

create table sigmere.sites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references sigmere.workspaces(id) on delete cascade,
  domain text not null,
  site_key text not null unique default replace(gen_random_uuid()::text, '-', ''),
  status text not null default 'waiting_for_tag' check (status in ('waiting_for_tag', 'live', 'silent', 'paused')),
  business_profile jsonb not null default '{}'::jsonb,
  industry text,
  city text,
  region text,
  country text,
  currency text not null default 'CAD',
  timezone text not null default 'America/Toronto',
  platform text,
  booking_tools jsonb not null default '[]'::jsonb,
  avg_client_value_cents bigint,
  value_source sigmere.value_source,
  allowed_origins text[] not null default '{}',
  cross_domains text[] not null default '{}',
  excluded_paths text[] not null default '{}',
  consent_settings jsonb not null default '{}'::jsonb,
  test_mode boolean not null default false,
  last_heartbeat_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, domain)
);
create index on sigmere.sites (workspace_id);

-- ---------------------------------------------------------------------------
-- Access helpers (security definer so policies don't recurse into members' RLS)
-- ---------------------------------------------------------------------------
create or replace function sigmere.member_role(ws uuid)
returns sigmere.member_role
language sql stable security definer set search_path = sigmere, pg_temp as $$
  -- Direct membership, or membership in the agency that owns this workspace.
  select coalesce(
    (select m.role from sigmere.members m where m.workspace_id = ws and m.user_id = auth.uid()),
    (select m.role from sigmere.workspaces w
       join sigmere.members m on m.workspace_id = w.parent_workspace_id and m.user_id = auth.uid()
      where w.id = ws and m.role <> 'client_viewer')
  );
$$;

create or replace function sigmere.is_member(ws uuid)
returns boolean language sql stable security definer set search_path = sigmere, pg_temp as $$
  select sigmere.member_role(ws) is not null;
$$;

create or replace function sigmere.can_edit(ws uuid)
returns boolean language sql stable security definer set search_path = sigmere, pg_temp as $$
  select sigmere.member_role(ws) in ('owner', 'admin', 'member');
$$;

create or replace function sigmere.can_admin(ws uuid)
returns boolean language sql stable security definer set search_path = sigmere, pg_temp as $$
  select sigmere.member_role(ws) in ('owner', 'admin');
$$;

create or replace function sigmere.site_workspace(s uuid)
returns uuid language sql stable security definer set search_path = sigmere, pg_temp as $$
  select workspace_id from sigmere.sites where id = s;
$$;

create or replace function sigmere.can_read_site(s uuid)
returns boolean language sql stable security definer set search_path = sigmere, pg_temp as $$
  select sigmere.is_member(sigmere.site_workspace(s));
$$;

create or replace function sigmere.can_edit_site(s uuid)
returns boolean language sql stable security definer set search_path = sigmere, pg_temp as $$
  select sigmere.can_edit(sigmere.site_workspace(s));
$$;

revoke all on function sigmere.member_role(uuid), sigmere.is_member(uuid), sigmere.can_edit(uuid),
  sigmere.can_admin(uuid), sigmere.site_workspace(uuid), sigmere.can_read_site(uuid), sigmere.can_edit_site(uuid)
  from public, anon;
grant execute on function sigmere.member_role(uuid), sigmere.is_member(uuid), sigmere.can_edit(uuid),
  sigmere.can_admin(uuid), sigmere.site_workspace(uuid), sigmere.can_read_site(uuid), sigmere.can_edit_site(uuid)
  to authenticated, service_role;

-- New workspace: creator becomes owner.
create or replace function sigmere.create_workspace(p_name text, p_kind sigmere.workspace_kind default 'business')
returns uuid language plpgsql security definer set search_path = sigmere, pg_temp as $$
declare ws uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into sigmere.workspaces (name, kind, created_by) values (p_name, p_kind, auth.uid()) returning id into ws;
  insert into sigmere.members (workspace_id, user_id, role) values (ws, auth.uid(), 'owner');
  return ws;
end $$;
revoke all on function sigmere.create_workspace(text, sigmere.workspace_kind) from public, anon;
grant execute on function sigmere.create_workspace(text, sigmere.workspace_kind) to authenticated;

-- ---------------------------------------------------------------------------
-- Events and visits
-- ---------------------------------------------------------------------------
create table sigmere.events (
  id uuid not null default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  visitor_id text not null,
  session_id text not null,
  ts timestamptz not null,
  type sigmere.event_type not null,
  url text,
  path text,
  referrer text,
  props jsonb not null default '{}'::jsonb,
  device text,
  browser text,
  in_app text,
  country text,
  region text,
  city text,
  fsa_approx text,
  consent_state text not null default 'unknown',
  received_at timestamptz not null default now(),
  primary key (site_id, ts, id)
) partition by range (ts);
create index on sigmere.events (site_id, type, ts desc);
create index on sigmere.events (site_id, visitor_id, ts);

-- Monthly partitions. Called now for the current + next 2 months, then nightly by cron.
create or replace function sigmere.ensure_event_partitions(months_ahead int default 2)
returns void language plpgsql security definer set search_path = sigmere, pg_temp as $$
declare
  m date;
  part text;
begin
  for i in 0..months_ahead loop
    m := (date_trunc('month', now()) + make_interval(months => i))::date;
    part := format('events_%s', to_char(m, 'YYYY_MM'));
    if to_regclass(format('sigmere.%I', part)) is null then
      execute format(
        'create table sigmere.%I partition of sigmere.events for values from (%L) to (%L)',
        part, m, (m + interval '1 month')::date
      );
      execute format('alter table sigmere.%I enable row level security', part);
    end if;
  end loop;
end $$;
revoke all on function sigmere.ensure_event_partitions(int) from public, anon, authenticated;
-- Catch-all so a late/early event never fails the insert.
create table sigmere.events_default partition of sigmere.events default;
alter table sigmere.events_default enable row level security;
select sigmere.ensure_event_partitions(2);

create table sigmere.sessions (
  id text not null,
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  visitor_id text not null,
  started_at timestamptz not null,
  ended_at timestamptz,
  landing_path text,
  source_id uuid,
  pages int not null default 0,
  engaged_ms bigint not null default 0,
  device text,
  primary key (site_id, id)
);
create index on sigmere.sessions (site_id, started_at desc);

create table sigmere.visitors (
  id text not null,
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  -- {email_sha256, phone_sha256}: hashes only, never raw values
  identity_hashes jsonb not null default '{}'::jsonb,
  first_source_id uuid,
  latest_source_id uuid,
  merged_into text,
  primary key (site_id, id)
);

-- ---------------------------------------------------------------------------
-- Sources and touches
-- ---------------------------------------------------------------------------
create table sigmere.sources (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  channel sigmere.channel not null,
  platform text,
  click_id_type text,
  click_id text,
  campaign_id text,
  adgroup_id text,
  keyword text,
  ad_id text,
  utm jsonb not null default '{}'::jsonb,
  confidence sigmere.confidence not null default 'unknown',
  detected_by text,
  created_at timestamptz not null default now()
);
create index on sigmere.sources (site_id, channel);
create index on sigmere.sources (site_id, click_id) where click_id is not null;

create table sigmere.touches (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  visitor_id text not null,
  session_id text not null,
  source_id uuid not null references sigmere.sources(id) on delete cascade,
  ts timestamptz not null,
  position int not null default 0
);
create index on sigmere.touches (site_id, visitor_id, ts);

-- ---------------------------------------------------------------------------
-- Leads and outcomes
-- ---------------------------------------------------------------------------
create table sigmere.leads (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  visitor_id text,
  session_id text,
  kind sigmere.lead_kind not null,
  ts timestamptz not null default now(),
  -- only name/email/phone/postal code/message/service, only with consent. Never passwords, card or health.
  fields_safe jsonb not null default '{}'::jsonb,
  postal_code text,
  fsa text,
  is_spam boolean not null default false,
  spam_reason text,
  dedupe_of uuid references sigmere.leads(id) on delete set null,
  first_touch_id uuid references sigmere.touches(id) on delete set null,
  last_touch_id uuid references sigmere.touches(id) on delete set null,
  value_cents bigint,
  value_state sigmere.value_source,
  status sigmere.lead_status not null default 'new',
  outcome_source sigmere.outcome_source not null default 'none',
  outcome_at timestamptz,
  is_test boolean not null default false,
  created_at timestamptz not null default now()
);
create index on sigmere.leads (site_id, ts desc);
create index on sigmere.leads (site_id, status);

create table sigmere.outcomes (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references sigmere.leads(id) on delete cascade,
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  stage sigmere.outcome_stage not null,
  value_cents bigint,
  source sigmere.outcome_source not null,
  ts timestamptz not null default now()
);
create index on sigmere.outcomes (lead_id);

-- ---------------------------------------------------------------------------
-- Connections and sending results back
-- ---------------------------------------------------------------------------
create table sigmere.connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references sigmere.workspaces(id) on delete cascade,
  site_id uuid references sigmere.sites(id) on delete cascade,
  provider text not null,
  status text not null default 'pending',
  external_account_id text,
  scopes text[] not null default '{}',
  -- reference to a secret held server-side (Supabase Vault). Never the token itself.
  token_ref text,
  last_sync_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
create index on sigmere.connections (workspace_id);

create table sigmere.ad_spend_daily (
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  date date not null,
  platform text not null,
  campaign_id text not null,
  campaign_name text,
  spend_cents bigint not null default 0,
  impressions bigint not null default 0,
  clicks bigint not null default 0,
  platform_conversions numeric not null default 0,
  primary key (site_id, date, platform, campaign_id)
);

create table sigmere.geo_spend_daily (
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  date date not null,
  platform text not null,
  campaign_id text not null,
  geo_level sigmere.geo_level not null,
  geo_code text not null,
  spend_cents bigint not null default 0,
  impressions bigint not null default 0,
  clicks bigint not null default 0,
  platform_conversions numeric not null default 0,
  primary key (site_id, date, platform, campaign_id, geo_level, geo_code)
);

create table sigmere.manual_spend (
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  platform text not null,
  amount_cents bigint not null check (amount_cents >= 0),
  entered_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (site_id, month, platform)
);

create table sigmere.conversion_uploads (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  lead_id uuid not null references sigmere.leads(id) on delete cascade,
  platform text not null,
  action text not null,
  stage sigmere.outcome_stage,
  value_cents bigint,
  value_state sigmere.value_source,
  -- estimated values are never sent unless the owner approved
  estimate_approved boolean not null default false,
  sent_at timestamptz,
  status text not null default 'queued',
  error text,
  match_type sigmere.match_type not null default 'none',
  check (value_state is null or value_state = 'crm' or estimate_approved)
);
create index on sigmere.conversion_uploads (site_id, status);

-- ---------------------------------------------------------------------------
-- Tracking checks and fixes
-- ---------------------------------------------------------------------------
create table sigmere.fixes (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  kind text not null,
  title text not null,
  config jsonb not null default '{}'::jsonb,
  status sigmere.fix_status not null default 'draft',
  scope_paths text[] not null default '{}',
  preview_token text unique default replace(gen_random_uuid()::text, '-', ''),
  approved_by uuid references auth.users(id) on delete set null,
  live_at timestamptz,
  undone_at timestamptz,
  created_at timestamptz not null default now()
);
create index on sigmere.fixes (site_id, status);

create table sigmere.checks (
  id uuid primary key default gen_random_uuid(),
  site_id uuid references sigmere.sites(id) on delete cascade, -- null for the public free check
  url text,
  run_at timestamptz not null default now(),
  score int check (score between 0 and 100),
  results jsonb not null default '{}'::jsonb
);
create index on sigmere.checks (site_id, run_at desc);

create table sigmere.check_problems (
  id uuid primary key default gen_random_uuid(),
  check_id uuid not null references sigmere.checks(id) on delete cascade,
  code text not null,
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  title text not null,
  detail text,
  fix_id uuid references sigmere.fixes(id) on delete set null
);

create table sigmere.experiments (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  fix_id uuid references sigmere.fixes(id) on delete cascade,
  variants jsonb not null default '[]'::jsonb,
  metric text not null,
  status text not null default 'draft',
  winner text,
  started_at timestamptz,
  ended_at timestamptz
);

-- ---------------------------------------------------------------------------
-- Insights, AI and change history
-- ---------------------------------------------------------------------------
create table sigmere.insights (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  period daterange not null,
  kind text not null,
  severity text not null,
  title text not null,
  why text,
  value_cents bigint,
  value_state sigmere.value_source,
  action jsonb not null default '{}'::jsonb,
  status text not null default 'open',
  created_at timestamptz not null default now()
);
create index on sigmere.insights (site_id, status);

create table sigmere.recommendations (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  kind text not null,
  title text not null,
  why text,
  impact jsonb not null default '{}'::jsonb,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open', 'approved', 'skipped', 'snoozed', 'applied', 'undone')),
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  snooze_until timestamptz,
  created_at timestamptz not null default now()
);
create index on sigmere.recommendations (site_id, status);

create table sigmere.changes (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  actor sigmere.change_actor not null,
  approved_by uuid references auth.users(id) on delete set null,
  kind text not null,
  -- always one plain sentence
  summary text not null check (length(summary) between 3 and 280 and summary !~ '\n'),
  before jsonb,
  after jsonb,
  external_op_id text,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
create index on sigmere.changes (site_id, created_at desc);

create table sigmere.scorecards (
  change_id uuid not null references sigmere.changes(id) on delete cascade,
  day int not null check (day in (7, 14, 30)),
  metrics jsonb not null default '{}'::jsonb,
  verdict sigmere.verdict not null default 'too_early',
  computed_at timestamptz not null default now(),
  primary key (change_id, day)
);

-- ---------------------------------------------------------------------------
-- Benchmarks and value (global reference data; no per-business data)
-- ---------------------------------------------------------------------------
create table sigmere.benchmarks (
  industry text not null,
  geo_level sigmere.geo_level not null,
  geo_code text not null,
  metric text not null,
  p25 numeric,
  p50 numeric,
  p75 numeric,
  n int not null,
  source text not null,
  as_of date not null,
  primary key (industry, geo_level, geo_code, metric, source),
  -- network benchmarks only for anonymised groups of at least 5 businesses
  check (source <> 'sigmere_network' or n >= 5)
);

create table sigmere.value_estimates (
  industry text not null,
  geo_code text not null,
  value_cents_low bigint not null,
  value_cents_high bigint not null,
  source text not null,
  as_of date not null,
  primary key (industry, geo_code, source),
  check (value_cents_low <= value_cents_high)
);

create table sigmere.fsa_boundaries (
  fsa text primary key,
  province text,
  geojson jsonb not null,
  households int,
  median_income_cents bigint,
  source text not null default 'Statistics Canada',
  as_of date
);

-- ---------------------------------------------------------------------------
-- Alerts, reports, sharing, AI usage
-- ---------------------------------------------------------------------------
create table sigmere.alerts (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  kind text not null,
  severity text not null,
  title text not null,
  opened_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index on sigmere.alerts (site_id) where resolved_at is null;

create table sigmere.reports (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  period daterange not null,
  data jsonb not null default '{}'::jsonb,
  status text not null default 'draft',
  sent_at timestamptz,
  pdf_url text
);

create table sigmere.share_links (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  -- store a hash of the token, never the token
  token_hash text not null unique,
  scope text not null default 'report',
  email_code_required boolean not null default false,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table sigmere.ai_threads (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text,
  created_at timestamptz not null default now()
);

create table sigmere.ai_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references sigmere.ai_threads(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'tool')),
  content jsonb not null,
  created_at timestamptz not null default now()
);

create table sigmere.ai_usage (
  id bigserial primary key,
  workspace_id uuid references sigmere.workspaces(id) on delete set null,
  site_id uuid references sigmere.sites(id) on delete set null,
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  created_at timestamptz not null default now()
);
create index on sigmere.ai_usage (created_at);

-- ---------------------------------------------------------------------------
-- Error log (Phase 0 error logging; service role writes, admins read)
-- ---------------------------------------------------------------------------
create table sigmere.error_log (
  id bigserial primary key,
  level text not null,
  app text not null,
  route text,
  site_id uuid,
  workspace_id uuid,
  message text not null,
  stack text,
  digest text,
  extra jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on sigmere.error_log (created_at desc);

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'sigmere' loop
    execute format('alter table sigmere.%I enable row level security', t);
  end loop;
end $$;

-- workspaces
create policy ws_read on sigmere.workspaces for select to authenticated using (sigmere.is_member(id));
create policy ws_update on sigmere.workspaces for update to authenticated using (sigmere.can_admin(id)) with check (sigmere.can_admin(id));
-- inserts go through sigmere.create_workspace(); deletes are owner-only via support for now.

-- members
create policy members_read on sigmere.members for select to authenticated using (sigmere.is_member(workspace_id));
create policy members_write on sigmere.members for all to authenticated
  using (sigmere.can_admin(workspace_id)) with check (sigmere.can_admin(workspace_id));

-- sites
create policy sites_read on sigmere.sites for select to authenticated using (sigmere.is_member(workspace_id));
create policy sites_insert on sigmere.sites for insert to authenticated with check (sigmere.can_admin(workspace_id));
create policy sites_update on sigmere.sites for update to authenticated using (sigmere.can_edit(workspace_id)) with check (sigmere.can_edit(workspace_id));
create policy sites_delete on sigmere.sites for delete to authenticated using (sigmere.can_admin(workspace_id));

-- connections (workspace-level)
create policy connections_read on sigmere.connections for select to authenticated using (sigmere.can_edit(workspace_id));
create policy connections_write on sigmere.connections for all to authenticated
  using (sigmere.can_admin(workspace_id)) with check (sigmere.can_admin(workspace_id));

-- Site-scoped tables: members read; editors write where users may write at all.
-- Ingest-only tables (events, sessions, visitors, sources, touches, ad_spend_daily, geo_spend_daily,
-- conversion_uploads, checks, check_problems, insights, scorecards, alerts, ai_usage) are written by the service role.
do $$
declare t text;
begin
  foreach t in array array[
    'events', 'sessions', 'visitors', 'sources', 'touches', 'leads', 'outcomes', 'ad_spend_daily', 'geo_spend_daily',
    'manual_spend', 'conversion_uploads', 'checks', 'fixes', 'experiments', 'insights', 'recommendations',
    'changes', 'alerts', 'reports', 'share_links', 'ai_threads'
  ] loop
    execute format('create policy %I on sigmere.%I for select to authenticated using (sigmere.can_read_site(site_id))', t || '_read', t);
  end loop;
  foreach t in array array[
    'leads', 'outcomes', 'manual_spend', 'fixes', 'experiments', 'recommendations', 'changes', 'reports', 'share_links', 'alerts', 'insights'
  ] loop
    execute format('create policy %I on sigmere.%I for insert to authenticated with check (sigmere.can_edit_site(site_id))', t || '_insert', t);
    execute format('create policy %I on sigmere.%I for update to authenticated using (sigmere.can_edit_site(site_id)) with check (sigmere.can_edit_site(site_id))', t || '_update', t);
  end loop;
end $$;

create policy check_problems_read on sigmere.check_problems for select to authenticated
  using (exists (select 1 from sigmere.checks c where c.id = check_id and c.site_id is not null and sigmere.can_read_site(c.site_id)));
create policy scorecards_read on sigmere.scorecards for select to authenticated
  using (exists (select 1 from sigmere.changes c where c.id = change_id and sigmere.can_read_site(c.site_id)));

-- AI threads/messages: private to the user who started them
create policy ai_threads_insert on sigmere.ai_threads for insert to authenticated
  with check (user_id = auth.uid() and sigmere.can_read_site(site_id));
create policy ai_messages_read on sigmere.ai_messages for select to authenticated
  using (exists (select 1 from sigmere.ai_threads t where t.id = thread_id and t.user_id = auth.uid()));
create policy ai_messages_insert on sigmere.ai_messages for insert to authenticated
  with check (exists (select 1 from sigmere.ai_threads t where t.id = thread_id and t.user_id = auth.uid()));
create policy ai_usage_read on sigmere.ai_usage for select to authenticated using (sigmere.can_admin(workspace_id));

-- Reference data: readable by any signed-in user (contains no per-business data)
create policy benchmarks_read on sigmere.benchmarks for select to authenticated using (true);
create policy value_estimates_read on sigmere.value_estimates for select to authenticated using (true);
create policy fsa_read on sigmere.fsa_boundaries for select to authenticated using (true);

-- error_log: no user policies (service role only)

grant select, insert, update, delete on all tables in schema sigmere to authenticated;
grant all on all tables in schema sigmere to service_role;
grant usage, select on all sequences in schema sigmere to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Jobs (Supabase cron). Skipped quietly if pg_cron isn't enabled yet.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('sigmere-event-partitions', '15 3 * * *', 'select sigmere.ensure_event_partitions(2)');
  end if;
end $$;
