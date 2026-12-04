-- v2 batch 5: Customers tabs (incl. Dropped off), offline customers, Campaigns columns, Area map.
-- Sigmere is data, not a CRM: an offline customer is a journey the owner completes, nothing more.

-- ---------------------------------------------------------------------------
-- Offline customers (walk-in, referral, returning...): name optional, source, date, outcome, value.
-- Stored as a lead with its own source + touch so every report counts it with the right channel.
-- ---------------------------------------------------------------------------
alter table sigmere.leads add column if not exists offline text
  check (offline in ('walk_in', 'referral', 'repeat', 'phone', 'other'));

create or replace function sigmere.add_offline_customer(p_site uuid, p_source text, p_name text, p_on date,
                                                         p_status text default 'booked', p_value_cents bigint default null,
                                                         p_postal text default null)
returns uuid language plpgsql security definer set search_path = sigmere, pg_temp as $$
declare
  v_key text := 'offline:' || gen_random_uuid();
  v_src uuid; v_touch uuid; v_lead uuid; v_ts timestamptz; v_fsa text;
begin
  if not coalesce(sigmere.can_edit_site(p_site), false) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_source is null or p_source not in ('walk_in', 'referral', 'repeat', 'phone', 'other') then raise exception 'unknown source' using errcode = '22023'; end if;
  if p_status is null or p_status not in ('new', 'booked', 'showed', 'won') then raise exception 'unknown status' using errcode = '22023'; end if;
  if p_on is null or p_on > current_date + 1 or p_on < current_date - 730 then raise exception 'date out of range' using errcode = '22023'; end if;
  if p_value_cents is not null and (p_value_cents < 0 or p_value_cents > 1000000000) then raise exception 'value out of range' using errcode = '22023'; end if;
  v_ts := (p_on::timestamp + interval '12 hours') at time zone coalesce((select timezone from sigmere.sites where id = p_site), 'UTC');
  v_fsa := upper(left(regexp_replace(coalesce(p_postal, ''), '\s', '', 'g'), 3));
  if v_fsa !~ '^[A-Z][0-9][A-Z]$' then v_fsa := null; end if;
  insert into sources (site_id, channel, platform, detected_by, confidence)
  values (p_site, (case p_source when 'referral' then 'referral' when 'repeat' then 'direct' when 'phone' then 'direct' else 'other' end)::sigmere.channel,
          'offline', 'owner', 'confirmed')
  returning id into v_src;
  insert into touches (site_id, visitor_id, session_id, source_id, ts) values (p_site, v_key, v_key, v_src, v_ts) returning id into v_touch;
  insert into leads (site_id, visitor_id, kind, ts, fields_safe, fsa, first_touch_id, last_touch_id, status, outcome_source, outcome_at, value_cents, offline)
  values (p_site, v_key, 'other', v_ts,
          case when nullif(trim(coalesce(p_name, '')), '') is null then '{}'::jsonb else jsonb_build_object('name', left(trim(p_name), 80)) end,
          v_fsa, v_touch, v_touch, p_status::sigmere.lead_status,
          (case when p_status = 'new' then 'none' else 'owner' end)::sigmere.outcome_source,
          case when p_status = 'new' then null else now() end,
          case when p_status = 'won' then p_value_cents end, p_source)
  returning id into v_lead;
  if p_status <> 'new' then
    insert into outcomes (lead_id, site_id, stage, value_cents, source)
    values (v_lead, p_site, p_status::sigmere.outcome_stage, case when p_status = 'won' then p_value_cents end, 'owner');
  end if;
  return v_lead;
end $$;
revoke all on function sigmere.add_offline_customer(uuid, text, text, date, text, bigint, text) from public, anon;
grant execute on function sigmere.add_offline_customer(uuid, text, text, date, text, bigint, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Dropped off: anonymous visitors who started a form, booking or checkout and left without becoming a customer.
-- ---------------------------------------------------------------------------
create or replace function sigmere.report_dropped(p_site uuid, p_from timestamptz, p_to timestamptz, p_f jsonb default '{}',
                                                  p_limit int default 100, p_offset int default 0)
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with s as (select id from sigmere.f_sessions(p_site, p_from, p_to, p_f)),
  st as (
    select e.visitor_id, max(e.ts) at,
           bool_or(e.type = 'form_start') form, bool_or(e.type = 'booking_click') booking,
           bool_or(e.type = 'pageview' and sigmere.page_type_of(p_site, e.path) = 'checkout') checkout
      from sigmere.events e
     where e.site_id = p_site and e.ts >= p_from and e.ts < p_to + interval '1 day'
       and e.type in ('form_start', 'booking_click', 'pageview') and e.session_id in (select id from s)
     group by e.visitor_id
  ),
  d as (
    select st.* from st
     where (st.form or st.booking or st.checkout)
       and not exists (select 1 from sigmere.leads l where l.site_id = p_site and l.visitor_id = st.visitor_id
                          and not l.is_spam and not l.is_test and l.ts >= p_from - interval '30 days' and l.ts < p_to + interval '7 days')
       and not exists (select 1 from sigmere.events c where c.site_id = p_site and c.visitor_id = st.visitor_id
                          and c.type in ('form_submit', 'booking_confirm', 'tel_tap') and c.ts >= p_from and c.ts < p_to + interval '7 days')
  )
  select jsonb_build_object(
    'total', (select count(*) from d),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('visitor_id', x.visitor_id, 'at', x.at,
                                       'step', case when x.checkout then 'checkout' when x.booking then 'booking' else 'form' end) order by x.at desc), '[]')
               from (select * from d order by at desc limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) x)
  );
$$;

-- Tab counts for Customers: All · Paid · Booked · Waiting · Dropped off.
create or replace function sigmere.customer_counts(p_site uuid, p_from timestamptz, p_to timestamptz, p_f jsonb default '{}')
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  select jsonb_build_object(
    'all', count(*), 'paid', count(*) filter (where status = 'won'),
    'booked', count(*) filter (where status in ('booked', 'showed', 'won')),
    'waiting', count(*) filter (where status = 'new'),
    'dropped', (sigmere.report_dropped(p_site, p_from, p_to, p_f, 1, 0)->>'total')::int)
    from sigmere.f_leads(p_site, p_from, p_to, p_f) where not is_spam and dedupe_of is null;
$$;

-- ---------------------------------------------------------------------------
-- Sources › Campaigns: what the platform says vs real customers, per campaign.
-- ---------------------------------------------------------------------------
create or replace function sigmere.report_campaigns(p_site uuid, p_from timestamptz, p_to timestamptz, p_f jsonb default '{}')
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with a as (
    select platform, campaign_id, max(campaign_name) name, sum(spend_cents)::bigint cents, sum(clicks)::bigint clicks, sum(platform_conversions) conv
      from sigmere.ad_spend_daily
     where site_id = p_site and date >= p_from::date and date <= (p_to - interval '1 microsecond')::date
       and (p_f->>'q' is null or p_f->>'q' = 'ads')
       and (p_f->>'plat' is null or (case platform when 'google_ads' then 'google' when 'meta' then 'meta' when 'bing_ads' then 'bing' else platform end) = p_f->>'plat')
       and (p_f->>'camp' is null or campaign_id = p_f->>'camp')
     group by 1, 2
  ),
  l as (
    select campaign_id, count(*) leads, count(*) filter (where status in ('booked', 'showed', 'won')) booked, count(*) filter (where status = 'won') won,
           sum(value_cents) filter (where status = 'won' and outcome_source <> 'none') won_cents
      from sigmere.f_leads(p_site, p_from, p_to, p_f)
     where not is_spam and dedupe_of is null and campaign_id is not null
     group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'platform', a.platform, 'id', a.campaign_id, 'name', a.name, 'cents', a.cents, 'clicks', a.clicks, 'conv', a.conv,
           'leads', coalesce(l.leads, 0), 'booked', coalesce(l.booked, 0), 'won', coalesce(l.won, 0), 'won_cents', l.won_cents)
         order by a.cents desc), '[]')
    from a left join l using (campaign_id);
$$;

-- ---------------------------------------------------------------------------
-- Sources › Area map (FSA report). Spend: Google Ads geographic view (Meta split = estimated).
-- Customer location order: the lead's own postal code (form / CRM), then the tag's approximate location.
-- Customers with no location are counted, never forced onto the map.
-- ---------------------------------------------------------------------------
alter table sigmere.fsa_boundaries add column if not exists name text;
alter table sigmere.fsa_boundaries add column if not exists metro text;
alter table sigmere.fsa_boundaries add column if not exists geo_unit text not null default 'fsa';
alter table sigmere.fsa_boundaries add column if not exists source_version text;
alter table sigmere.fsa_boundaries add column if not exists center jsonb;
create index if not exists fsa_boundaries_metro on sigmere.fsa_boundaries (metro);
alter table sigmere.geo_spend_daily add column if not exists estimated boolean not null default false;

create or replace function sigmere.report_areas(p_site uuid, p_from timestamptz, p_to timestamptz, p_f jsonb default '{}')
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with g as (
    select upper(geo_code) code, sum(spend_cents)::bigint cents, sum(impressions)::bigint impr, sum(clicks)::bigint clicks,
           bool_or(estimated or platform <> 'google_ads') est
      from sigmere.geo_spend_daily
     where site_id = p_site and geo_level = 'fsa'
       and date >= p_from::date and date <= (p_to - interval '1 microsecond')::date
       and (p_f->>'q' is null or p_f->>'q' = 'ads')
       and (p_f->>'plat' is null or (case platform when 'google_ads' then 'google' when 'meta' then 'meta' when 'bing_ads' then 'bing' else platform end) = p_f->>'plat')
       and (p_f->>'camp' is null or campaign_id = p_f->>'camp')
       and (p_f->>'area' is null or upper(geo_code) = upper(p_f->>'area'))
     group by 1
  ),
  v as (
    select upper(fsa_approx) code, count(*) visits from sigmere.f_sessions(p_site, p_from, p_to, p_f)
     where fsa_approx is not null group by 1
  ),
  lraw as (
    select l.id, l.status, upper(coalesce(l.fsa, s.fsa_approx)) code,
           case when l.fsa is not null then (case when l.outcome_source = 'crm' then 'crm' else 'form' end)
                when s.fsa_approx is not null then 'tag' end method
      from sigmere.f_leads(p_site, p_from, p_to, p_f) l
      left join sigmere.sessions s on s.site_id = p_site and s.id = l.session_id
     where not l.is_spam and l.dedupe_of is null
  ),
  lc as (
    select code, count(*) leads, count(*) filter (where status in ('booked', 'showed', 'won')) booked, count(*) filter (where status = 'won') won
      from lraw where code is not null group by 1
  ),
  codes as (select code from g union select code from v union select code from lc)
  select jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(jsonb_build_object(
               'code', c.code, 'cents', coalesce(g.cents, 0), 'est', coalesce(g.est, false), 'impr', coalesce(g.impr, 0), 'clicks', coalesce(g.clicks, 0),
               'visits', coalesce(v.visits, 0), 'leads', coalesce(lc.leads, 0), 'booked', coalesce(lc.booked, 0), 'won', coalesce(lc.won, 0))), '[]')
               from codes c left join g using (code) left join v using (code) left join lc using (code)
              where c.code ~ '^[A-Z0-9]{3,5}$'),
    'leads_total', (select count(*) from lraw),
    'no_location', (select count(*) from lraw where code is null),
    'by_method', (select coalesce(jsonb_object_agg(method, n), '{}') from (select method, count(*) n from lraw where method is not null group by 1) x),
    'outcomes_known', coalesce((select bool_or(status <> 'new') from lraw), false),
    'spend_synced', exists (select 1 from sigmere.geo_spend_daily where site_id = p_site and geo_level = 'fsa')
  );
$$;

grant execute on function sigmere.report_dropped(uuid, timestamptz, timestamptz, jsonb, int, int), sigmere.customer_counts(uuid, timestamptz, timestamptz, jsonb),
  sigmere.report_campaigns(uuid, timestamptz, timestamptz, jsonb), sigmere.report_areas(uuid, timestamptz, timestamptz, jsonb)
  to authenticated, service_role;
