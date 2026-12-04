-- v2: global filters (one shared query builder), saved views, hostname on every event,
-- and the unverified-domain queue. The tag on tag.hintonad.com is not touched by any of this.

-- ---------------------------------------------------------------------------
-- Hostname + path on every event; a visit keeps its landing host and approximate area
-- ---------------------------------------------------------------------------
create or replace function sigmere.host_of(p_url text)
returns text language sql immutable parallel safe set search_path = pg_catalog, pg_temp as $$
  select nullif(regexp_replace(lower(substring(p_url from '^[a-zA-Z][a-zA-Z0-9+.-]*://([^/:?#]+)')), '^www\.', ''), '');
$$;

alter table sigmere.events add column if not exists hostname text;
alter table sigmere.sessions add column if not exists landing_host text;
alter table sigmere.sessions add column if not exists fsa_approx text;

update sigmere.events set hostname = sigmere.host_of(url) where hostname is null and url is not null;
update sigmere.sessions s
   set landing_host = f.host, fsa_approx = coalesce(s.fsa_approx, f.fsa)
  from (
    select distinct on (site_id, session_id) site_id, session_id, sigmere.host_of(url) host, fsa_approx fsa
      from sigmere.events where type = 'pageview' order by site_id, session_id, ts
  ) f
 where f.site_id = s.site_id and f.session_id = s.id and s.landing_host is null;
create index if not exists sessions_site_started on sigmere.sessions (site_id, started_at);
create or replace function sigmere.ingest(p jsonb)
returns jsonb
language plpgsql security definer set search_path = sigmere, pg_temp as $$
declare
  v_site uuid := (p->>'site_id')::uuid;
  v_vid text := p->>'visitor_id';
  v_sid text := p->>'session_id';
  v_min timestamptz;
  v_max timestamptz;
  v_pages int;
  v_engaged bigint;
  v_landing text;
  v_host text;
  v_source uuid;
  v_first_touch uuid;
  v_last_touch uuid;
  v_dupe uuid;
  v_recent int;
  v_spam boolean;
  v_reason text;
  v_ts timestamptz;
  v_other text;
  l jsonb;
  n_events int := 0;
  n_leads int := 0;
begin
  if v_site is null or v_vid is null or v_sid is null then
    raise exception 'site_id, visitor_id and session_id are required';
  end if;

  -- Events
  insert into events (site_id, visitor_id, session_id, ts, type, url, hostname, path, referrer, props,
                      device, browser, in_app, country, region, city, fsa_approx, consent_state)
  select v_site, v_vid, v_sid, (e->>'ts')::timestamptz, (e->>'type')::event_type, e->>'url', sigmere.host_of(e->>'url'), e->>'path', e->>'referrer',
         coalesce(e->'props', '{}'::jsonb), p->>'device', p->>'browser', p->>'in_app', p->>'country', p->>'region',
         p->>'city', p->>'fsa_approx', coalesce(p->>'consent_state', 'unknown')
  from jsonb_array_elements(coalesce(p->'events', '[]'::jsonb)) e;
  get diagnostics n_events = row_count;

  select min((e->>'ts')::timestamptz), max((e->>'ts')::timestamptz),
         count(*) filter (where e->>'type' = 'pageview'),
         coalesce(sum(nullif(e->'props'->>'eng', '')::bigint) filter (where e->>'type' = 'heartbeat'), 0),
         (array_agg(e->>'path' order by (e->>'ts')::timestamptz) filter (where e->>'type' = 'pageview'))[1],
         (array_agg(sigmere.host_of(e->>'url') order by (e->>'ts')::timestamptz) filter (where e->>'type' = 'pageview'))[1]
    into v_min, v_max, v_pages, v_engaged, v_landing, v_host
  from jsonb_array_elements(coalesce(p->'events', '[]'::jsonb)) e;
  v_min := coalesce(v_min, now());
  v_max := coalesce(v_max, now());

  -- Visitor
  insert into visitors (site_id, id, first_seen, last_seen)
  values (v_site, v_vid, v_min, v_max)
  on conflict (site_id, id) do update
    set last_seen = greatest(visitors.last_seen, excluded.last_seen),
        first_seen = least(visitors.first_seen, excluded.first_seen);

  -- Session (the tag keeps the id; 30 min idle starts a new one)
  insert into sessions (site_id, id, visitor_id, started_at, ended_at, landing_path, landing_host, pages, engaged_ms, device, fsa_approx)
  values (v_site, v_sid, v_vid, v_min, v_max, v_landing, v_host, v_pages, v_engaged, p->>'device', p->>'fsa_approx')
  on conflict (site_id, id) do update
    set started_at = least(sessions.started_at, excluded.started_at),
        ended_at = greatest(sessions.ended_at, excluded.ended_at),
        pages = sessions.pages + excluded.pages,
        engaged_ms = sessions.engaged_ms + excluded.engaged_ms,
        landing_path = coalesce(sessions.landing_path, excluded.landing_path),
        landing_host = coalesce(sessions.landing_host, excluded.landing_host),
        fsa_approx = coalesce(sessions.fsa_approx, excluded.fsa_approx);

  -- Source and touch: once per session
  if jsonb_typeof(p->'source') = 'object' then
    select source_id into v_source from sessions where site_id = v_site and id = v_sid;
    if v_source is null then
      insert into sources (site_id, channel, platform, click_id_type, click_id, campaign_id, utm, confidence, detected_by)
      values (v_site, (p->'source'->>'channel')::channel, p->'source'->>'platform', p->'source'->>'click_id_type',
              p->'source'->>'click_id', p->'source'->>'campaign_id', coalesce(p->'source'->'utm', '{}'::jsonb),
              coalesce((p->'source'->>'confidence')::confidence, 'unknown'), p->'source'->>'detected_by')
      returning id into v_source;
      insert into touches (site_id, visitor_id, session_id, source_id, ts, position)
      values (v_site, v_vid, v_sid, v_source, v_min,
              (select count(*) from touches t where t.site_id = v_site and t.visitor_id = v_vid));
      update sessions set source_id = v_source where site_id = v_site and id = v_sid;
      update visitors
         set first_source_id = coalesce(first_source_id, v_source),
             latest_source_id = v_source
       where site_id = v_site and id = v_vid;
    end if;
  end if;

  -- Leads
  for l in select * from jsonb_array_elements(coalesce(p->'leads', '[]'::jsonb)) loop
    v_ts := (l->>'ts')::timestamptz;
    v_spam := coalesce((l->>'is_spam')::boolean, false);
    v_reason := l->>'spam_reason';

    -- Repeated submissions: a 4th form from the same visitor within an hour is spam.
    if not v_spam and l->>'kind' = 'form' then
      select count(*) into v_recent from leads
       where site_id = v_site and visitor_id = v_vid and kind = 'form' and ts > v_ts - interval '1 hour';
      if v_recent >= 3 then v_spam := true; v_reason := 'repeated'; end if;
    end if;

    -- Dedupe: same visitor + kind, or same email/phone, within 24 h → points at the first one.
    select id into v_dupe from leads
     where site_id = v_site and dedupe_of is null and is_spam = false
       and ts > v_ts - interval '24 hours' and ts <= v_ts
       and ((visitor_id = v_vid and kind = (l->>'kind')::lead_kind)
         or (l->>'email_sha256' is not null and email_sha256 = l->>'email_sha256')
         or (l->>'phone_sha256' is not null and phone_sha256 = l->>'phone_sha256'))
     order by ts
     limit 1;

    select id into v_first_touch from touches where site_id = v_site and visitor_id = v_vid order by ts, position limit 1;
    select id into v_last_touch from touches where site_id = v_site and visitor_id = v_vid order by ts desc, position desc limit 1;

    insert into leads (site_id, visitor_id, session_id, kind, ts, fields_safe, postal_code, fsa, is_spam, spam_reason,
                       dedupe_of, first_touch_id, last_touch_id, is_test, email_sha256, phone_sha256)
    values (v_site, v_vid, v_sid, (l->>'kind')::lead_kind, v_ts, coalesce(l->'fields_safe', '{}'::jsonb),
            l->>'postal_code', l->>'fsa', v_spam, v_reason, v_dupe, v_first_touch, v_last_touch,
            coalesce((l->>'is_test')::boolean, false), l->>'email_sha256', l->>'phone_sha256');
    n_leads := n_leads + 1;

    -- Identity: hashes only. Cross-device merge only when the same email/phone hash is on two visitors.
    if l->>'email_sha256' is not null or l->>'phone_sha256' is not null then
      update visitors
         set identity_hashes = identity_hashes
               || jsonb_strip_nulls(jsonb_build_object('email_sha256', l->>'email_sha256', 'phone_sha256', l->>'phone_sha256'))
       where site_id = v_site and id = v_vid;
      select v.id into v_other from visitors v
       where v.site_id = v_site and v.id <> v_vid and v.merged_into is null
         and ((l->>'email_sha256' is not null and v.identity_hashes->>'email_sha256' = l->>'email_sha256')
           or (l->>'phone_sha256' is not null and v.identity_hashes->>'phone_sha256' = l->>'phone_sha256'))
       order by v.first_seen
       limit 1;
      if v_other is not null then
        -- The newer visitor points at the older one.
        update visitors set merged_into = v_other
         where site_id = v_site and id = v_vid
           and first_seen >= (select first_seen from visitors where site_id = v_site and id = v_other);
        update visitors set merged_into = v_vid
         where site_id = v_site and id = v_other
           and first_seen > (select first_seen from visitors where site_id = v_site and id = v_vid);
      end if;
    end if;
  end loop;

  -- The tag is alive
  update sites set status = 'live', last_heartbeat_at = now()
   where id = v_site and (status <> 'live' or last_heartbeat_at is null or last_heartbeat_at < now() - interval '1 minute');

  return jsonb_build_object('events', n_events, 'leads', n_leads);
end $$;
revoke all on function sigmere.ingest(jsonb) from public, anon, authenticated;
grant execute on function sigmere.ingest(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Unverified domains: the tag ran somewhere not on the allowed list. Nothing from there is counted
-- until someone who can edit the site approves it (stops copied tags and staging sites).
-- ---------------------------------------------------------------------------
create table if not exists sigmere.unverified_domains (
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  hostname text not null check (hostname ~ '^[a-z0-9.-]{1,253}$'),
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  hits int not null default 1,
  example_path text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'ignored')),
  decided_at timestamptz,
  primary key (site_id, hostname)
);
alter table sigmere.unverified_domains enable row level security;
create policy unverified_domains_read on sigmere.unverified_domains for select to authenticated using (sigmere.can_read_site(site_id));
grant select on sigmere.unverified_domains to authenticated;

-- Called by the tag service only. Capped at 50 hostnames per site so a scraped tag can't flood it.
create or replace function sigmere.note_unverified_domain(p_site uuid, p_host text, p_path text)
returns void language sql security definer set search_path = sigmere, pg_temp as $$
  insert into unverified_domains (site_id, hostname, example_path)
  select p_site, lower(p_host), left(p_path, 300)
   where lower(p_host) ~ '^[a-z0-9.-]{1,253}$'
     and (select count(*) from unverified_domains where site_id = p_site) < 50
  on conflict (site_id, hostname) do update
    set last_seen = now(), hits = unverified_domains.hits + 1,
        example_path = coalesce(unverified_domains.example_path, excluded.example_path);
$$;
revoke all on function sigmere.note_unverified_domain(uuid, text, text) from public, anon, authenticated;
grant execute on function sigmere.note_unverified_domain(uuid, text, text) to service_role;

-- Approve (adds it to the allowed list) or ignore. Editors of the site only.
create or replace function sigmere.decide_unverified_domain(p_site uuid, p_host text, p_approve boolean)
returns void language plpgsql security definer set search_path = sigmere, pg_temp as $$
begin
  if not coalesce(sigmere.can_edit_site(p_site), false) then raise exception 'not allowed' using errcode = '42501'; end if;
  update unverified_domains set status = case when p_approve then 'approved' else 'ignored' end, decided_at = now()
   where site_id = p_site and hostname = lower(p_host);
  if not found then raise exception 'no such domain' using errcode = 'P0002'; end if;
  if p_approve then
    update sites set allowed_origins = (select array_agg(distinct d) from unnest(allowed_origins || lower(p_host)) d)
     where id = p_site;
  end if;
end $$;
revoke all on function sigmere.decide_unverified_domain(uuid, text, boolean) from public, anon;
grant execute on function sigmere.decide_unverified_domain(uuid, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Saved views: named filter sets per site. Your own, plus the ones teammates shared.
-- ---------------------------------------------------------------------------
create table if not exists sigmere.saved_views (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  query text not null default '' check (length(query) <= 2000),
  shared boolean not null default false,
  created_at timestamptz not null default now(),
  unique (site_id, user_id, name)
);
alter table sigmere.saved_views enable row level security;
create policy saved_views_read on sigmere.saved_views for select to authenticated
  using (sigmere.can_read_site(site_id) and (user_id = auth.uid() or shared));
create policy saved_views_insert on sigmere.saved_views for insert to authenticated
  with check (user_id = auth.uid() and sigmere.can_read_site(site_id));
create policy saved_views_update on sigmere.saved_views for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and sigmere.can_read_site(site_id));
create policy saved_views_delete on sigmere.saved_views for delete to authenticated using (user_id = auth.uid());
grant select, insert, update, delete on sigmere.saved_views to authenticated;

-- ---------------------------------------------------------------------------
-- The one filter builder. p_f = {q, site, plat, camp, kw, dev, lp, area, vis}; {} = everything.
-- Same lists as QUICK_CHANNELS in @hntn/sigmere filters.ts.
-- ---------------------------------------------------------------------------
create or replace function sigmere.platform_of(p_channel text, p_platform text)
returns text language sql immutable parallel safe set search_path = pg_catalog, pg_temp as $$
  select coalesce(nullif(p_platform, ''), case
    when p_channel like 'google_%' then 'google'
    when p_channel like 'meta_%' then 'meta'
    when p_channel like 'bing_%' then 'bing'
    when p_channel in ('tiktok', 'linkedin', 'email', 'referral', 'direct') then p_channel
    else 'other' end);
$$;

create or replace function sigmere.f_match(p_f jsonb, p_channel text, p_platform text, p_campaign text, p_keyword text,
                                           p_ad text, p_device text, p_lp text, p_host text, p_area text, p_is_new boolean)
returns boolean language sql immutable parallel safe set search_path = pg_catalog, pg_temp as $$
  select (p_f->>'q' is null or p_channel = any (case p_f->>'q'
              when 'ads' then array['google_ads', 'meta_paid', 'bing_ads', 'tiktok', 'linkedin']
              when 'organic' then array['google_organic', 'bing_organic', 'meta_organic']
              when 'maps' then array['google_maps']
              when 'ai' then array['ai_assistant']
              else array[p_channel] end))
     and (p_f->>'plat' is null or sigmere.platform_of(p_channel, p_platform) = p_f->>'plat')
     and (p_f->>'camp' is null or p_campaign = p_f->>'camp')
     and (p_f->>'kw' is null or p_keyword = p_f->>'kw' or p_ad = p_f->>'kw')
     and (p_f->>'dev' is null or p_device = p_f->>'dev')
     and (p_f->>'lp' is null or coalesce(p_lp, '/') = p_f->>'lp')
     and (p_f->>'site' is null or p_host = p_f->>'site')
     and (p_f->>'area' is null or upper(p_area) = upper(p_f->>'area'))
     and (p_f->>'vis' is null or p_is_new = (p_f->>'vis' = 'new'));
$$;

-- Visits in a window that match the filters, with everything the filters look at.
create or replace function sigmere.f_sessions(p_site uuid, p_from timestamptz, p_to timestamptz, p_f jsonb default '{}')
returns table (id text, visitor_id text, started_at timestamptz, ended_at timestamptz, landing_path text, landing_host text,
               source_id uuid, pages int, engaged_ms bigint, device text, fsa_approx text,
               channel text, platform text, campaign_id text, keyword text, ad_id text, is_new boolean)
language sql stable security invoker set search_path = sigmere, pg_temp as $$
  select x.* from (
    select s.id, s.visitor_id, s.started_at, s.ended_at, s.landing_path, s.landing_host, s.source_id, s.pages, s.engaged_ms,
           s.device, s.fsa_approx, coalesce(src.channel::text, 'direct') channel, sigmere.platform_of(coalesce(src.channel::text, 'direct'), src.platform) platform,
           src.campaign_id, src.keyword, src.ad_id,
           case when p_f ? 'vis' then not exists (
             select 1 from sigmere.sessions o where o.site_id = s.site_id and o.visitor_id = s.visitor_id and o.started_at < s.started_at)
           end is_new
      from sigmere.sessions s left join sigmere.sources src on src.id = s.source_id
     where s.site_id = p_site and s.started_at >= p_from and s.started_at < p_to
  ) x
  where coalesce(p_f, '{}') = '{}'
     or sigmere.f_match(p_f, x.channel, x.platform, x.campaign_id, x.keyword, x.ad_id, x.device, x.landing_path, x.landing_host, x.fsa_approx, x.is_new);
$$;

-- Leads in a window that match the filters. Source = last touch (as every report); page, device,
-- website and visitor come from the visit the lead happened in; area prefers the lead's own postal code.
-- A lead with no visit (CRM, typed in) only counts when no page-level filter is set.
create or replace function sigmere.f_leads(p_site uuid, p_from timestamptz, p_to timestamptz, p_f jsonb default '{}')
returns table (id uuid, visitor_id text, session_id text, kind sigmere.lead_kind, ts timestamptz, status sigmere.lead_status,
               outcome_source sigmere.outcome_source, value_cents bigint, is_spam boolean, dedupe_of uuid, fsa text,
               channel text, platform text, campaign_id text, keyword text, device text, landing_path text)
language sql stable security invoker set search_path = sigmere, pg_temp as $$
  select x.id, x.visitor_id, x.session_id, x.kind, x.ts, x.status, x.outcome_source, x.value_cents, x.is_spam, x.dedupe_of, x.fsa,
         x.channel, x.platform, x.campaign_id, x.keyword, x.device, x.landing_path
    from (
    select l.*, coalesce(src.channel::text, 'direct') channel, sigmere.platform_of(coalesce(src.channel::text, 'direct'), src.platform) platform,
           src.campaign_id, src.keyword, src.ad_id, s.device, s.landing_path, s.landing_host, coalesce(l.fsa, s.fsa_approx) area,
           case when p_f ? 'vis' and s.id is not null then not exists (
             select 1 from sigmere.sessions o where o.site_id = s.site_id and o.visitor_id = s.visitor_id and o.started_at < s.started_at)
           end is_new
      from sigmere.leads l
      left join sigmere.touches t on t.id = l.last_touch_id
      left join sigmere.sources src on src.id = t.source_id
      left join sigmere.sessions s on s.site_id = l.site_id and s.id = l.session_id
     where l.site_id = p_site and l.ts >= p_from and l.ts < p_to and not l.is_test
  ) x
  where coalesce(p_f, '{}') = '{}'
     or sigmere.f_match(p_f, x.channel, x.platform, x.campaign_id, x.keyword, x.ad_id, x.device, x.landing_path, x.landing_host, x.area, x.is_new);
$$;

-- Spend honours traffic type, platform and campaign. It can't honour page-level filters (the app says so).
create or replace function sigmere.spend_f(p_site uuid, p_from timestamptz, p_to timestamptz, p_f jsonb default '{}')
returns table (platform text, cents bigint) language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with synced as (
    select a.platform, a.campaign_id, a.spend_cents
      from sigmere.ad_spend_daily a
     where a.site_id = p_site and a.date >= p_from::date and a.date <= (p_to - interval '1 microsecond')::date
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
  ),
  all_spend as (
    select platform, campaign_id, spend_cents cents from synced
    union all select platform, null, cents from manual
  )
  select platform, sum(cents)::bigint from all_spend
   where (p_f->>'q' is null or p_f->>'q' = 'ads')
     and (p_f->>'plat' is null or (case platform when 'google_ads' then 'google' when 'meta' then 'meta' when 'bing_ads' then 'bing' else platform end) = p_f->>'plat')
     and (p_f->>'camp' is null or campaign_id = p_f->>'camp')
   group by platform;
$$;

-- ---------------------------------------------------------------------------
-- Reports, now filtered. Same output as before; the old 3-argument calls keep working (p_f defaults to {}).
-- ---------------------------------------------------------------------------
drop function if exists sigmere.report_overview(uuid, timestamptz, timestamptz);
create or replace function sigmere.report_overview(p_site uuid, p_from timestamptz, p_to timestamptz, p_f jsonb default '{}')
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with site as (select timezone from sigmere.sites where id = p_site),
  s as (select * from sigmere.f_sessions(p_site, p_from, p_to, p_f)),
  l as (select * from sigmere.f_leads(p_site, p_from, p_to, p_f)),
  good as (select * from l where not is_spam and dedupe_of is null),
  reach as (
    select count(distinct e.session_id) n from sigmere.events e
     where e.site_id = p_site and e.ts >= p_from and e.ts < p_to
       and e.type in ('form_start', 'tel_tap', 'sms_tap', 'whatsapp_tap', 'mailto_tap', 'booking_click')
       and (coalesce(p_f, '{}') = '{}' or e.session_id in (select id from s))
  )
  select jsonb_build_object(
    'visits', (select count(*) from s),
    'visitors', (select count(distinct visitor_id) from s),
    'engaged', (select count(*) from s where pages > 1 or engaged_ms >= 10000),
    'reached_out', (select n from reach),
    'leads', (select count(*) from good),
    'calls', (select count(*) from good where kind = 'call'),
    'forms', (select count(*) from good where kind = 'form'),
    'bookings', (select count(*) from good where kind = 'booking'),
    'booked', (select count(*) from good where status in ('booked', 'showed', 'won')),
    'won', (select count(*) from good where status = 'won'),
    'won_cents', (select sum(value_cents) from good where status = 'won' and outcome_source <> 'none' and value_cents is not null),
    'with_outcome', (select count(*) from good where status <> 'new'),
    'spam_blocked', (select count(*) from l where is_spam),
    'duplicates_removed', (select count(*) from l where dedupe_of is not null and not is_spam),
    'spend_cents', (select sum(cents) from sigmere.spend_f(p_site, p_from, p_to, p_f)),
    'by_channel', (select coalesce(jsonb_agg(x order by x.leads desc), '[]') from (
        select channel, count(*) leads, count(*) filter (where status in ('booked', 'showed', 'won')) booked from good group by channel) x),
    'by_hour', (select coalesce(jsonb_agg(n order by h), '[]') from (
        select h, (select count(*) from good where extract(hour from ts at time zone (select timezone from site)) = h) n
          from generate_series(0, 23) h) x),
    'by_dow', (select coalesce(jsonb_agg(n order by d), '[]') from (
        select d, (select count(*) from good where extract(isodow from ts at time zone (select timezone from site)) = d) n
          from generate_series(1, 7) d) x)
  );
$$;

drop function if exists sigmere.report_sources(uuid, timestamptz, timestamptz);
create or replace function sigmere.report_sources(p_site uuid, p_from timestamptz, p_to timestamptz, p_f jsonb default '{}')
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with s as (select * from sigmere.f_sessions(p_site, p_from, p_to, p_f)),
  good as (select * from sigmere.f_leads(p_site, p_from, p_to, p_f) where not is_spam and dedupe_of is null),
  chans as (select channel from s union select channel from good)
  select jsonb_build_object(
    'channels', (select coalesce(jsonb_agg(x order by x.leads desc, x.visits desc), '[]') from (
      select c.channel,
             (select count(*) from s where s.channel = c.channel) visits,
             (select count(*) from good g where g.channel = c.channel) leads,
             (select count(*) from good g where g.channel = c.channel and g.status in ('booked', 'showed', 'won')) booked,
             (select count(*) from good g where g.channel = c.channel and g.status = 'won') won,
             (select sum(value_cents) from good g where g.channel = c.channel and g.status = 'won' and g.outcome_source <> 'none') won_cents
        from chans c) x),
    'ai_assistants', (select coalesce(jsonb_agg(x order by x.visits desc), '[]') from (
      select coalesce(platform, 'other') platform, count(*) visits from s where channel = 'ai_assistant' group by 1) x),
    'spend', (select coalesce(jsonb_object_agg(platform, cents), '{}') from sigmere.spend_f(p_site, p_from, p_to, p_f))
  );
$$;

drop function if exists sigmere.report_website(uuid, timestamptz, timestamptz);
create or replace function sigmere.report_website(p_site uuid, p_from timestamptz, p_to timestamptz, p_f jsonb default '{}')
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with s as (select * from sigmere.f_sessions(p_site, p_from, p_to, p_f)),
  ev as (
    select * from sigmere.events
     where site_id = p_site and ts >= p_from and ts < p_to and type <> 'heartbeat'
       and (coalesce(p_f, '{}') = '{}' or session_id in (select id from s))
  ),
  good as (select session_id from sigmere.f_leads(p_site, p_from, p_to, p_f) where not is_spam and dedupe_of is null),
  last_page as (
    select distinct on (session_id) session_id, path from ev where type = 'pageview' order by session_id, ts desc
  ),
  fstart as (select props->>'f' f, session_id from ev where type = 'form_start'),
  fsend as (select props->>'f' f, session_id from ev where type = 'form_submit'),
  vit as (select (props->>'lcp')::numeric lcp, (props->>'inp')::numeric inp, (props->>'cls')::numeric cls from ev where type = 'web_vital' and device = 'phone')
  select jsonb_build_object(
    'pages', (select coalesce(jsonb_agg(x order by x.visits desc), '[]') from (
      select coalesce(landing_path, '/') path, count(*) visits, count(*) filter (where s.id in (select session_id from good)) leads
        from s group by 1 order by 2 desc limit 25) x),
    'devices', (select coalesce(jsonb_agg(x order by x.visits desc), '[]') from (
      select coalesce(device, 'unknown') device, count(*) visits, count(*) filter (where s.id in (select session_id from good)) leads
        from s group by 1) x),
    'forms', (select coalesce(jsonb_agg(x order by x.started desc), '[]') from (
      select f.f form, count(distinct f.session_id) started,
             (select count(distinct session_id) from fsend where fsend.f = f.f) sent,
             (select jsonb_agg(y) from (
               select e.props->>'fl' field, count(*) n from ev e
                where e.type = 'form_field_exit' and e.props->>'f' = f.f
                  and e.session_id not in (select session_id from fsend where fsend.f = f.f)
                group by 1 order by 2 desc limit 3) y) drop_fields
        from fstart f group by f.f limit 10) x),
    'clicks', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (
      select type::text kind, props->>'s' element, count(*) n from ev where type in ('rage_click', 'dead_click') group by 1, 2 order by 3 desc limit 15) x),
    'errors', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (
      select props->>'m' message, count(*) n, count(distinct session_id) sessions, max(path) example_path from ev where type = 'js_error' group by 1 order by 2 desc limit 15) x),
    'exits', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (
      select path, count(*) n from last_page group by 1 order by 2 desc limit 10) x),
    'speed', (select jsonb_build_object(
      'n', count(*),
      'lcp_p75', percentile_cont(0.75) within group (order by lcp) filter (where lcp > 0),
      'inp_p75', percentile_cont(0.75) within group (order by inp) filter (where inp > 0),
      'cls_p75', percentile_cont(0.75) within group (order by cls)) from vit)
  );
$$;

-- ---------------------------------------------------------------------------
-- The picker: values for one dimension with visit counts, under every other filter already set.
-- ---------------------------------------------------------------------------
create or replace function sigmere.filter_values(p_site uuid, p_from timestamptz, p_to timestamptz, p_f jsonb, p_dim text)
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with s as (select * from sigmere.f_sessions(p_site, p_from, p_to, coalesce(p_f, '{}') - p_dim)),
  sv as (
    select s.*, case when p_dim = 'vis' then not exists (
             select 1 from sigmere.sessions o where o.site_id = p_site and o.visitor_id = s.visitor_id and o.started_at < s.started_at) end new_v
      from s
  ),
  v as (
    select case p_dim
             when 'site' then landing_host when 'plat' then platform when 'camp' then campaign_id
             when 'kw' then coalesce(keyword, ad_id) when 'dev' then device when 'lp' then coalesce(landing_path, '/')
             when 'area' then upper(fsa_approx) when 'vis' then case when new_v then 'new' else 'returning' end
           end val
      from sv
  ),
  names as (
    select campaign_id, max(campaign_name) campaign_name from sigmere.ad_spend_daily
     where site_id = p_site and p_dim = 'camp' and campaign_name is not null group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object('v', x.val, 'label', coalesce(n.campaign_name, x.val), 'n', x.n) order by x.n desc), '[]')
    from (select val, count(*) n from v where val is not null and val <> '' group by val order by count(*) desc limit 50) x
    left join names n on p_dim = 'camp' and n.campaign_id = x.val;
$$;

-- Sidebar: consent share and how many hostnames a site's visits come from (the Website filter shows at 2+).
create or replace function sigmere.site_nav_stats(p_site uuid)
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with ev as (
    select distinct on (session_id) session_id, consent_state from sigmere.events
     where site_id = p_site and ts > now() - interval '30 days' and type = 'pageview'
     order by session_id, ts
  )
  select jsonb_build_object(
    'visits', (select count(*) from ev),
    'consented', (select count(*) from ev where consent_state <> 'denied'),
    'hosts', (select count(distinct landing_host) from sigmere.sessions where site_id = p_site and started_at > now() - interval '90 days' and landing_host is not null),
    'unverified', (select count(*) from sigmere.unverified_domains where site_id = p_site and status = 'pending')
  );
$$;

grant execute on function sigmere.host_of(text), sigmere.platform_of(text, text),
  sigmere.f_match(jsonb, text, text, text, text, text, text, text, text, text, boolean),
  sigmere.f_sessions(uuid, timestamptz, timestamptz, jsonb), sigmere.f_leads(uuid, timestamptz, timestamptz, jsonb),
  sigmere.spend_f(uuid, timestamptz, timestamptz, jsonb),
  sigmere.report_overview(uuid, timestamptz, timestamptz, jsonb), sigmere.report_sources(uuid, timestamptz, timestamptz, jsonb),
  sigmere.report_website(uuid, timestamptz, timestamptz, jsonb), sigmere.filter_values(uuid, timestamptz, timestamptz, jsonb, text),
  sigmere.site_nav_stats(uuid)
  to authenticated, service_role;
