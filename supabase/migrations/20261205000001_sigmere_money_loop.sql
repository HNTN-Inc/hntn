-- Phase 4: Google Ads connection + the money loop, CRM outcomes in, one-tap owner outcome questions.
-- Tokens live in Supabase Vault, named by connection id; the app reaches them only with the service role.

-- ---------------------------------------------------------------------------
-- Connections: one per site per provider; non-secret settings in config
-- ---------------------------------------------------------------------------
alter table sigmere.connections add column if not exists config jsonb not null default '{}'::jsonb;
alter table sigmere.connections add column if not exists connected_by uuid references auth.users(id) on delete set null;
-- not partial, so upserts can target it; workspace-level rows (site_id null) never collide
create unique index if not exists connections_site_provider on sigmere.connections (site_id, provider);

-- Secrets: stored and read by connection id (never by a reference a user could edit).
create or replace function sigmere.store_connection_secret(p_connection uuid, p_secret text)
returns void language plpgsql security definer set search_path = sigmere, vault, pg_temp as $$
declare n text := 'sigmere_conn_' || p_connection; existing uuid;
begin
  select id into existing from vault.secrets where name = n;
  if existing is null then
    perform vault.create_secret(p_secret, n, 'Sigmere connection token');
  else
    perform vault.update_secret(existing, p_secret);
  end if;
  update sigmere.connections set token_ref = n where id = p_connection;
end $$;

create or replace function sigmere.read_connection_secret(p_connection uuid)
returns text language sql stable security definer set search_path = sigmere, vault, pg_temp as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'sigmere_conn_' || p_connection;
$$;

create or replace function sigmere.drop_connection_secret(p_connection uuid)
returns void language sql security definer set search_path = sigmere, vault, pg_temp as $$
  delete from vault.secrets where name = 'sigmere_conn_' || p_connection;
  update sigmere.connections set token_ref = null where id = p_connection;
$$;

-- The shared secret pg_cron sends to the app's job endpoint. Created once, kept only in Vault.
create or replace function sigmere.cron_secret()
returns text language plpgsql security definer set search_path = sigmere, vault, pg_temp as $$
declare s text;
begin
  select decrypted_secret into s from vault.decrypted_secrets where name = 'sigmere_cron_secret';
  if s is null then
    s := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    perform vault.create_secret(s, 'sigmere_cron_secret', 'Sigmere job endpoint secret');
  end if;
  return s;
end $$;

revoke all on function sigmere.store_connection_secret(uuid, text), sigmere.read_connection_secret(uuid),
  sigmere.drop_connection_secret(uuid), sigmere.cron_secret() from public, anon, authenticated;
grant execute on function sigmere.store_connection_secret(uuid, text), sigmere.read_connection_secret(uuid),
  sigmere.drop_connection_secret(uuid), sigmere.cron_secret() to service_role;

-- ---------------------------------------------------------------------------
-- Conversion uploads: uploads, retractions and restatements, one row each
-- ---------------------------------------------------------------------------
alter table sigmere.conversion_uploads add column if not exists kind text not null default 'upload'
  check (kind in ('upload', 'retract', 'restate'));
alter table sigmere.conversion_uploads add column if not exists order_id text;
alter table sigmere.conversion_uploads add column if not exists click_id_type text;
alter table sigmere.conversion_uploads add column if not exists conversion_at timestamptz;
-- when the stage happened (lead sent, booked, won): "time from outcome to platform" is sent_at - outcome_at
alter table sigmere.conversion_uploads add column if not exists outcome_at timestamptz;
alter table sigmere.conversion_uploads add column if not exists attempts int not null default 0;
alter table sigmere.conversion_uploads add column if not exists created_at timestamptz not null default now();
create unique index if not exists conversion_uploads_once on sigmere.conversion_uploads (lead_id, platform, action) where kind = 'upload';
create index if not exists conversion_uploads_lead on sigmere.conversion_uploads (lead_id);

-- The original rule blocked the owner's own (real) amounts. Real = crm or owner; estimates need approval.
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'sigmere.conversion_uploads'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) like '%estimate_approved%' loop
    execute format('alter table sigmere.conversion_uploads drop constraint %I', c);
  end loop;
end $$;
alter table sigmere.conversion_uploads add constraint conversion_uploads_estimates_need_approval
  check (value_state is distinct from 'local_estimate' or estimate_approved);

-- ---------------------------------------------------------------------------
-- Google Ads detail: click lookup (gclid → campaign / ad group / keyword / area) and search terms
-- ---------------------------------------------------------------------------
create table if not exists sigmere.ad_clicks (
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  platform text not null default 'google_ads',
  click_id text not null,
  date date not null,
  campaign_id text,
  campaign_name text,
  adgroup_id text,
  adgroup_name text,
  keyword text,
  match_type text,
  geo_ref text,
  primary key (site_id, platform, click_id)
);
create table if not exists sigmere.search_terms_daily (
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  date date not null,
  platform text not null default 'google_ads',
  campaign_id text not null,
  adgroup_id text not null,
  search_term text not null,
  keyword text,
  spend_cents bigint not null default 0,
  impressions bigint not null default 0,
  clicks bigint not null default 0,
  platform_conversions numeric not null default 0,
  primary key (site_id, date, platform, campaign_id, adgroup_id, search_term)
);
alter table sigmere.ad_clicks enable row level security;
alter table sigmere.search_terms_daily enable row level security;
create policy ad_clicks_read on sigmere.ad_clicks for select to authenticated using (sigmere.can_read_site(site_id));
create policy search_terms_read on sigmere.search_terms_daily for select to authenticated using (sigmere.can_read_site(site_id));

-- ---------------------------------------------------------------------------
-- One-tap owner outcome questions (no CRM). Token stored hashed; answers go through the server.
-- ---------------------------------------------------------------------------
create table if not exists sigmere.outcome_asks (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  lead_id uuid not null references sigmere.leads(id) on delete cascade unique,
  token_sha256 text not null unique,
  sent_to text,
  asks int not null default 0,
  last_sent_at timestamptz,
  answered_at timestamptz,
  answer text check (answer in ('booked', 'won', 'not_a_fit')),
  given_up_at timestamptz,
  created_at timestamptz not null default now()
);
alter table sigmere.outcome_asks enable row level security;
create policy outcome_asks_read on sigmere.outcome_asks for select to authenticated using (sigmere.can_read_site(site_id));
-- One-tap owner emails are off until the owner turns them on in Connections (they go to real inboxes)
alter table sigmere.sites add column if not exists outcome_emails boolean not null default false;

-- ---------------------------------------------------------------------------
-- Spend: synced platform spend wins over the monthly number typed in Settings
-- ---------------------------------------------------------------------------
create or replace function sigmere.spend_in_range(p_site uuid, p_from timestamptz, p_to timestamptz)
returns table (platform text, cents bigint) language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with synced as (
    select a.platform, sum(a.spend_cents)::bigint cents
      from sigmere.ad_spend_daily a
     where a.site_id = p_site and a.date >= p_from::date and a.date <= (p_to - interval '1 microsecond')::date
     group by a.platform
  ),
  manual as (
    select m.platform,
           round(sum(m.amount_cents::numeric
             * greatest(0, extract(epoch from (least(p_to, (m.month + interval '1 month')::timestamptz) - greatest(p_from, m.month::timestamptz))))
             / extract(epoch from ((m.month + interval '1 month')::timestamptz - m.month::timestamptz))))::bigint cents
      from sigmere.manual_spend m
     where m.site_id = p_site and m.month < p_to and (m.month + interval '1 month') > p_from
       and not exists (select 1 from synced s where s.platform = m.platform)
     group by m.platform
  )
  select platform, cents from synced union all select platform, cents from manual;
$$;

-- ---------------------------------------------------------------------------
-- What the loop worker needs per lead: click id, hashes, consent, stage times. Service role only.
-- ---------------------------------------------------------------------------
create or replace function sigmere.loop_candidates(p_site uuid, p_since timestamptz)
returns table (
  lead_id uuid, ts timestamptz, kind sigmere.lead_kind, is_test boolean, is_spam boolean, dedupe_of uuid,
  status sigmere.lead_status, outcome_source sigmere.outcome_source, value_cents bigint, value_state sigmere.value_source,
  booked_at timestamptz, won_at timestamptz, lost_at timestamptz,
  click_id_type text, click_id text, click_at timestamptz,
  email_sha256 text, phone_sha256 text, consent text
) language sql stable security definer set search_path = sigmere, pg_temp as $$
  select l.id, l.ts, l.kind, l.is_test, l.is_spam, l.dedupe_of, l.status, l.outcome_source, l.value_cents, l.value_state,
         coalesce(o.booked_at, case when l.status in ('booked', 'showed', 'won') then l.outcome_at end),
         coalesce(o.won_at, case when l.status = 'won' then l.outcome_at end),
         coalesce(o.lost_at, case when l.status = 'lost' then l.outcome_at end),
         c.click_id_type, c.click_id, c.ts,
         v.identity_hashes->>'email_sha256', v.identity_hashes->>'phone_sha256',
         coalesce(e.consent_state, 'unknown')
    from sigmere.leads l
    left join lateral (
      select min(ts) filter (where stage in ('booked', 'showed', 'won')) booked_at,
             min(ts) filter (where stage = 'won') won_at,
             max(ts) filter (where stage in ('lost', 'cancel', 'refund')) lost_at
        from sigmere.outcomes where lead_id = l.id
    ) o on true
    -- the latest Google click this visitor came from, up to 90 days before the lead
    left join lateral (
      select s.click_id_type, s.click_id, t.ts
        from sigmere.touches t join sigmere.sources s on s.id = t.source_id
       where t.site_id = l.site_id and t.visitor_id = l.visitor_id and l.visitor_id is not null
         and s.click_id_type in ('gclid', 'gbraid', 'wbraid') and s.click_id is not null
         and t.ts <= l.ts + interval '5 minutes' and t.ts > l.ts - interval '90 days'
       order by t.ts desc limit 1
    ) c on true
    left join sigmere.visitors v on v.site_id = l.site_id and v.id = l.visitor_id
    left join lateral (
      select ev.consent_state from sigmere.events ev
       where ev.site_id = l.site_id and ev.visitor_id = l.visitor_id and ev.ts <= l.ts + interval '1 hour'
         and ev.ts > l.ts - interval '1 day'
       order by ev.ts desc limit 1
    ) e on true
   where l.site_id = p_site and (l.ts >= p_since or l.outcome_at >= p_since);
$$;
revoke all on function sigmere.loop_candidates(uuid, timestamptz) from public, anon, authenticated;
grant execute on function sigmere.loop_candidates(uuid, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- Loop health (spec 7.4): match rate, upload success, outcome → platform time, rejections
-- ---------------------------------------------------------------------------
create or replace function sigmere.loop_health(p_site uuid, p_days int default 30)
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with u as (
    select * from sigmere.conversion_uploads
     where site_id = p_site and platform = 'google_ads' and created_at >= now() - make_interval(days => p_days)
  ),
  l as (
    select l.id, v.identity_hashes, exists (
             select 1 from sigmere.touches t join sigmere.sources s on s.id = t.source_id
              where t.site_id = l.site_id and t.visitor_id = l.visitor_id and s.click_id_type in ('gclid', 'gbraid', 'wbraid')
                and t.ts > l.ts - interval '90 days' and t.ts <= l.ts + interval '5 minutes') has_click
      from sigmere.leads l
      left join sigmere.visitors v on v.site_id = l.site_id and v.id = l.visitor_id
     where l.site_id = p_site and l.ts >= now() - make_interval(days => p_days)
       and not l.is_test and not l.is_spam and l.dedupe_of is null
  )
  select jsonb_build_object(
    'days', p_days,
    'leads', (select count(*) from l),
    'with_click', (select count(*) from l where has_click),
    'matchable', (select count(*) from l where has_click or identity_hashes ? 'email_sha256' or identity_hashes ? 'phone_sha256'),
    'sent', (select count(*) from u where status = 'sent'),
    'failed', (select count(*) from u where status = 'failed'),
    'queued', (select count(*) from u where status in ('queued', 'retry')),
    'waiting_approval', (select count(*) from u where status = 'needs_approval'),
    'by_match', (select coalesce(jsonb_object_agg(match_type, n), '{}') from (
        select match_type, count(*) n from u where status = 'sent' and kind = 'upload' group by match_type) x),
    'median_minutes', (select round(extract(epoch from percentile_cont(0.5) within group (order by sent_at - outcome_at)) / 60)
                         from u where status = 'sent' and outcome_at is not null),
    'late', (select count(*) from u where status = 'sent' and outcome_at is not null and sent_at - outcome_at > interval '1 hour'),
    'rejections', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (
        select error, count(*) n, max(created_at) last from u where status = 'failed' group by error limit 5) x),
    'last_sent_at', (select max(sent_at) from u where status = 'sent')
  );
$$;

-- Alert when the loop slips: failed uploads, or uploads stuck for over an hour.
create or replace function sigmere.loop_alerts()
returns void language plpgsql security definer set search_path = sigmere, pg_temp as $$
declare r record;
begin
  for r in select s.id, (select count(*) from sigmere.conversion_uploads u where u.site_id = s.id and u.status = 'failed'
                           and u.created_at > now() - interval '7 days') failed,
                        (select count(*) from sigmere.conversion_uploads u where u.site_id = s.id and u.status in ('queued', 'retry')
                           and u.created_at < now() - interval '1 hour') stuck
             from sigmere.sites s
            where exists (select 1 from sigmere.connections c where c.site_id = s.id and c.provider = 'google_ads' and c.status = 'active') loop
    if r.failed > 0 or r.stuck > 0 then
      perform sigmere.open_alert(r.id, 'loop_slipping', 'high', 'Results aren''t reaching Google Ads',
        format('%s rejected and %s waiting over an hour in the last 7 days. See Tracking → Results back to Google.', r.failed, r.stuck));
    else
      perform sigmere.resolve_alert(r.id, 'loop_slipping');
    end if;
  end loop;
end $$;
revoke all on function sigmere.loop_alerts() from public, anon, authenticated;
grant execute on function sigmere.loop_alerts() to service_role;

-- ---------------------------------------------------------------------------
-- Schedule: every 15 min pg_cron asks the app to sync and send (pg_net), with the Vault secret.
-- Skipped where pg_cron / pg_net / Vault aren't available (local test Postgres).
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net')
     and exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_extension where extname = 'supabase_vault') then
    create extension if not exists pg_net;
    perform sigmere.cron_secret();
    perform cron.schedule('sigmere-loop', '*/15 * * * *', $job$
      select net.http_post(
        url := 'https://app.sigmere.com/api/jobs/loop',
        headers := jsonb_build_object('authorization', 'Bearer ' || sigmere.cron_secret(), 'content-type', 'application/json'),
        body := '{}'::jsonb,
        timeout_milliseconds := 55000)
    $job$);
    perform cron.schedule('sigmere-loop-alerts', '40 * * * *', 'select sigmere.loop_alerts()');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Sources page: truth gap (Google's count vs real leads vs booked) and keywords / search terms
-- ---------------------------------------------------------------------------
create or replace function sigmere.report_ads(p_site uuid, p_from timestamptz, p_to timestamptz)
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with d as (select p_from::date f, (p_to - interval '1 microsecond')::date t),
  spend as (
    select coalesce(sum(spend_cents), 0) cents, coalesce(sum(clicks), 0) clicks, coalesce(sum(platform_conversions), 0) conv
      from sigmere.ad_spend_daily, d where site_id = p_site and platform = 'google_ads' and date between d.f and d.t
  ),
  gl as (
    select l.id, l.status, l.value_cents, src.keyword, src.click_id is not null has_click
      from sigmere.leads l
      join sigmere.touches t on t.id = l.last_touch_id
      join sigmere.sources src on src.id = t.source_id
     where l.site_id = p_site and l.ts >= p_from and l.ts < p_to and not l.is_test and not l.is_spam and l.dedupe_of is null
       and src.channel = 'google_ads'
  ),
  kw as (
    select coalesce(keyword, '(unknown)') keyword, sum(spend_cents) cents, sum(clicks) clicks, sum(platform_conversions) conv
      from sigmere.search_terms_daily, d where site_id = p_site and date between d.f and d.t group by 1
  ),
  kl as (select keyword, count(*) leads, count(*) filter (where status in ('booked', 'showed', 'won')) booked from gl where keyword is not null group by 1),
  terms as (
    select search_term, max(keyword) keyword, sum(spend_cents) cents, sum(clicks) clicks, sum(platform_conversions) conv
      from sigmere.search_terms_daily, d where site_id = p_site and date between d.f and d.t group by 1
  )
  select jsonb_build_object(
    'synced', exists (select 1 from sigmere.ad_spend_daily where site_id = p_site and platform = 'google_ads'),
    'spend_cents', (select cents from spend), 'clicks', (select clicks from spend), 'platform_conversions', (select conv from spend),
    'leads', (select count(*) from gl), 'leads_with_click', (select count(*) from gl where has_click),
    'booked', (select count(*) from gl where status in ('booked', 'showed', 'won')),
    'won', (select count(*) from gl where status = 'won'),
    'keywords', (select coalesce(jsonb_agg(x order by x.cents desc nulls last), '[]') from (
        select coalesce(kw.keyword, kl.keyword) keyword, kw.cents, kw.clicks, kw.conv, coalesce(kl.leads, 0) leads, coalesce(kl.booked, 0) booked
          from kw full join kl on kl.keyword = kw.keyword limit 25) x),
    'wasted_terms', (select coalesce(jsonb_agg(x order by x.cents desc), '[]') from (
        select search_term, keyword, cents, clicks from terms where conv = 0 and cents > 0 order by cents desc limit 15) x),
    'top_terms', (select coalesce(jsonb_agg(x order by x.conv desc, x.cents desc), '[]') from (
        select search_term, keyword, cents, clicks, conv from terms where conv > 0 order by conv desc, cents desc limit 10) x)
  );
$$;
grant execute on function sigmere.report_ads(uuid, timestamptz, timestamptz) to authenticated;
grant execute on function sigmere.loop_health(uuid, int) to authenticated;
