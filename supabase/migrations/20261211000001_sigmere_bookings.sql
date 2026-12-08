-- Bookings: (1) booking clicks counted as soft leads, per site, opt-in; (2) confirmed bookings from Google Analytics 4.

-- ---------------------------------------------------------------------------
-- 1. Booking clicks as soft leads
-- ---------------------------------------------------------------------------
alter table sigmere.sites add column if not exists booking_clicks_as_leads boolean not null default false;
alter table sigmere.leads add column if not exists is_soft boolean not null default false;
comment on column sigmere.leads.is_soft is 'A click to an outside booking tool, counted as a lead by the owner''s choice. The booking itself was not seen. Never sent to ad platforms, never used for accuracy or benchmarks.';
create unique index if not exists leads_soft_once on sigmere.leads (site_id, visitor_id, ts) where is_soft;

/**
 * Turns booking clicks into soft leads for sites that opted in. At most one per visitor per day;
 * a click within a day of another lead from the same visitor is marked a duplicate of it.
 */
create or replace function sigmere.promote_booking_clicks(p_site uuid default null, p_since interval default '2 days')
returns int language plpgsql security definer set search_path = sigmere, pg_temp as $$
declare
  n int := 0;
  r record;
  v_dupe uuid;
  v_first uuid;
  v_last uuid;
begin
  for r in
    select distinct on (e.site_id, e.visitor_id, date_trunc('day', e.ts)) e.site_id, e.visitor_id, e.session_id, e.ts, s.test_mode
      from events e join sites s on s.id = e.site_id
     where s.booking_clicks_as_leads and (p_site is null or s.id = p_site)
       and e.type = 'booking_click' and e.ts > now() - p_since and e.visitor_id is not null
       and not exists (select 1 from leads l where l.site_id = e.site_id and l.visitor_id = e.visitor_id and l.is_soft
                          and l.ts > e.ts - interval '24 hours' and l.ts < e.ts + interval '24 hours')
     order by e.site_id, e.visitor_id, date_trunc('day', e.ts), e.ts
  loop
    select id into v_dupe from leads
     where site_id = r.site_id and visitor_id = r.visitor_id and dedupe_of is null and not is_spam
       and ts > r.ts - interval '24 hours' and ts < r.ts + interval '24 hours'
     order by ts limit 1;
    select id into v_first from touches where site_id = r.site_id and visitor_id = r.visitor_id order by ts, position limit 1;
    select id into v_last from touches where site_id = r.site_id and visitor_id = r.visitor_id and ts <= r.ts order by ts desc, position desc limit 1;
    insert into leads (site_id, visitor_id, session_id, kind, ts, is_soft, dedupe_of, first_touch_id, last_touch_id, is_test)
    values (r.site_id, r.visitor_id, r.session_id, 'booking', r.ts, true, v_dupe, v_first, coalesce(v_last, v_first), r.test_mode)
    on conflict do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function sigmere.promote_booking_clicks(uuid, interval) from public, anon, authenticated;
grant execute on function sigmere.promote_booking_clicks(uuid, interval) to service_role;

/** Owner/admin switch. Turning on also counts the last 90 days; turning off removes soft leads that have no outcome. */
create or replace function sigmere.set_booking_clicks_as_leads(p_site uuid, p_on boolean)
returns int language plpgsql security definer set search_path = sigmere, pg_temp as $$
declare n int := 0; v_ws uuid;
begin
  select workspace_id into v_ws from sites where id = p_site;
  if v_ws is null or not coalesce(sigmere.can_admin(v_ws), false) then raise exception 'not allowed'; end if;
  update sites set booking_clicks_as_leads = p_on where id = p_site;
  if p_on then
    n := sigmere.promote_booking_clicks(p_site, interval '90 days');
  else
    delete from leads l where l.site_id = p_site and l.is_soft and l.status = 'new'
       and not exists (select 1 from outcomes o where o.lead_id = l.id);
    get diagnostics n = row_count;
  end if;
  insert into changes (site_id, actor, approved_by, kind, summary, before, after)
  values (p_site, 'user', auth.uid(), 'setting',
          case when p_on then format('Counted clicks to the booking tool as leads (not confirmed). %s added from the last 90 days.', n)
               else format('Stopped counting booking clicks as leads. %s removed.', n) end,
          jsonb_build_object('booking_clicks_as_leads', not p_on), jsonb_build_object('booking_clicks_as_leads', p_on));
  return n;
end $$;
revoke all on function sigmere.set_booking_clicks_as_leads(uuid, boolean) from public, anon;
grant execute on function sigmere.set_booking_clicks_as_leads(uuid, boolean) to authenticated;

-- Soft leads are never sent to Google Ads, and never count in accuracy checks or network benchmarks.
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
   where l.site_id = p_site and not l.is_soft and (l.ts >= p_since or l.outcome_at >= p_since);
$$;

create or replace function sigmere.accuracy_leads(p_site uuid, p_since timestamptz)
returns table (id uuid, ts timestamptz, kind sigmere.lead_kind, visitor_id text, email_sha256 text, phone_sha256 text,
               is_test boolean, is_spam boolean, spam_reason text, dedupe_of uuid, channel text)
language sql stable security definer set search_path = sigmere, pg_temp as $$
  select l.id, l.ts, l.kind, l.visitor_id, v.identity_hashes->>'email_sha256', v.identity_hashes->>'phone_sha256',
         l.is_test, l.is_spam, l.spam_reason, l.dedupe_of, src.channel::text
    from sigmere.leads l
    left join sigmere.visitors v on v.site_id = l.site_id and v.id = l.visitor_id
    left join sigmere.touches t on t.id = l.last_touch_id
    left join sigmere.sources src on src.id = t.source_id
   where l.site_id = p_site and l.ts >= p_since and not l.is_soft;
$$;

create or replace function sigmere.compute_network_benchmarks()
returns integer language plpgsql security definer set search_path = sigmere, pg_temp as $$
declare n int := 0;
begin
  delete from benchmarks where source = 'sigmere_network' and metric = 'visit_to_lead';
  with per_site as (
    select s.id, s.industry, s.region, s.country,
           (select count(*) from sessions x where x.site_id = s.id and x.started_at > now() - interval '90 days') as visits,
           (select count(*) from leads l where l.site_id = s.id and l.ts > now() - interval '90 days'
              and not l.is_spam and not l.is_test and not l.is_soft and l.dedupe_of is null) as leads
      from sites s
     where s.industry is not null and s.status in ('live', 'silent')
  ), rated as (
    select industry, region, country, leads::numeric / visits as rate from per_site where visits >= 100
  ), groups as (
    select industry, 'region'::geo_level as lvl, upper(region) as code, rate from rated where region is not null
    union all
    select industry, 'country'::geo_level, upper(country), rate from rated where country is not null
  )
  insert into benchmarks (industry, geo_level, geo_code, metric, p25, p50, p75, n, source, as_of)
  select industry, lvl, code, 'visit_to_lead',
         percentile_cont(0.25) within group (order by rate),
         percentile_cont(0.5) within group (order by rate),
         percentile_cont(0.75) within group (order by rate),
         count(*), 'sigmere_network', current_date
    from groups group by industry, lvl, code having count(*) >= 5;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Confirmed bookings from Google Analytics 4 (counts only; nothing personal)
-- ---------------------------------------------------------------------------
create table if not exists sigmere.ga4_bookings_daily (
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  day date not null,
  source text not null,
  medium text not null,
  campaign text not null default '',
  campaign_id text not null default '',
  channel sigmere.channel not null,
  bookings int not null check (bookings >= 0),
  event_name text not null,
  synced_at timestamptz not null default now(),
  primary key (site_id, day, source, medium, campaign, campaign_id)
);
alter table sigmere.ga4_bookings_daily enable row level security;
create policy ga4_bookings_read on sigmere.ga4_bookings_daily for select to authenticated using (sigmere.can_read_site(site_id));
revoke insert, update, delete on sigmere.ga4_bookings_daily from authenticated;

-- Booking clicks per day and channel (for "N clicked to book → M confirmed").
create or replace function sigmere.booking_clicks_by_channel(p_site uuid, p_from timestamptz, p_to timestamptz)
returns table (channel text, clicks bigint, visitors bigint)
language sql stable security definer set search_path = sigmere, pg_temp as $$
  select coalesce(src.channel::text, 'direct'), count(*), count(distinct e.visitor_id)
    from events e
    left join sessions se on se.site_id = e.site_id and se.id = e.session_id
    left join sources src on src.id = se.source_id
   where e.site_id = p_site and e.type = 'booking_click' and e.ts >= p_from and e.ts < p_to
     and sigmere.can_read_site(p_site)
   group by 1;
$$;
grant execute on function sigmere.booking_clicks_by_channel(uuid, timestamptz, timestamptz) to authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('sigmere-booking-clicks', '*/15 * * * *', 'select sigmere.promote_booking_clicks()');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Messages from the sigmere.com contact page. Service role only.
-- ---------------------------------------------------------------------------
create table if not exists sigmere.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  email text not null check (length(email) between 3 and 200),
  company text check (length(company) <= 200),
  topic text not null default 'general' check (topic in ('general', 'agency', 'support', 'privacy')),
  message text not null check (length(message) between 1 and 4000),
  emailed boolean not null default false,
  created_at timestamptz not null default now()
);
alter table sigmere.contact_messages enable row level security;
revoke all on sigmere.contact_messages from anon, authenticated;
