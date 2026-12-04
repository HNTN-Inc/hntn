-- v2 batch 3–4: page roles (master plan §3.10) and the Journey Map (drop-off, common paths, who gets credit).
-- Additive only. The tag and ingest are unchanged.

-- ---------------------------------------------------------------------------
-- Page types. Auto-detected (URL here; CMS, content and behaviour by the nightly job), owner-correctable.
-- A confirmed (owner) row is never overwritten by detection.
-- ---------------------------------------------------------------------------
create table if not exists sigmere.page_types (
  site_id uuid not null references sigmere.sites(id) on delete cascade,
  path text not null check (length(path) between 1 and 500),
  type text not null check (type in ('home', 'service', 'landing', 'location', 'pricing', 'product', 'blog', 'faq', 'about',
                                     'contact', 'booking', 'cart', 'checkout', 'thanks', 'legal', 'other')),
  role text not null,
  detected_by text not null check (detected_by in ('cms', 'url', 'content', 'behaviour', 'owner')),
  confirmed boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (site_id, path)
);
alter table sigmere.page_types enable row level security;
create policy page_types_read on sigmere.page_types for select to authenticated using (sigmere.can_read_site(site_id));
grant select on sigmere.page_types to authenticated;

create or replace function sigmere.page_role(p_type text)
returns text language sql immutable parallel safe set search_path = pg_catalog, pg_temp as $$
  select case p_type
    when 'home' then 'routes'
    when 'service' then 'decides' when 'landing' then 'decides' when 'location' then 'decides'
    when 'pricing' then 'decides' when 'product' then 'decides'
    when 'blog' then 'brings' when 'faq' then 'answers' when 'about' then 'trust'
    when 'contact' then 'converts' when 'booking' then 'converts' when 'cart' then 'converts' when 'checkout' then 'converts'
    when 'thanks' then 'confirms'
    else 'none' end;
$$;

create or replace function sigmere.norm_path(p text)
returns text language sql immutable parallel safe set search_path = pg_catalog, pg_temp as $$
  select coalesce(nullif(regexp_replace(
           case when left(x, 1) = '/' then x else '/' || x end, '(.)/+$', '\1'), ''), '/')
    from (select lower(split_part(split_part(coalesce(p, '/'), '?', 1), '#', 1)) x) y;
$$;

-- Same rules, same order as URL_RULES in packages/sigmere/src/pages.ts (the DB test checks they agree).
create or replace function sigmere.page_type_auto(p_path text)
returns text language sql immutable parallel safe set search_path = pg_catalog, pg_temp as $$
  select case
    when p = '/' or p ~ '^/(home|index(\.html?|\.php)?)$' then 'home'
    when p ~ '(^|/)(thank-?you|thanks|merci|confirm(ation|ed)?|order-received|success)(/|$)' then 'thanks'
    when p ~ '(^|/)(checkout|check-out|payment)(/|$)' then 'checkout'
    when p ~ '(^|/)(cart|basket|bag)(/|$)' then 'cart'
    when p ~ '(^|/)(privacy|privacy-policy|terms|terms-of-service|terms-and-conditions|cookies?|cookie-policy|accessibility|legal|disclaimer)(/|$)' then 'legal'
    when p ~ '(^|/)(blog|news|articles?|posts?|resources|insights|tips)(/|$)' or p ~ '^/\d{4}/\d{2}/' then 'blog'
    when p ~ '(^|/)(pricing|prices|rates|fees|cost|costs|packages|plans)(/|$)' then 'pricing'
    when p ~ '(^|/)(book|book-now|book-online|booking|bookings|appointments?|schedule|request-(an-)?appointment|reserve)(/|$)' then 'booking'
    when p ~ '(^|/)(contact|contact-us|get-a-quote|quote|free-quote|estimate|free-estimate|get-in-touch)(/|$)' then 'contact'
    when p ~ '(^|/)(faq|faqs|help|support|questions)(/|$)' then 'faq'
    when p ~ '(^|/)(about|about-us|team|our-team|staff|meet-the-team|reviews|testimonials|why-us)(/|$)' then 'about'
    when p ~ '(^|/)(product|products|shop|store|collections?|item)(/|$)' then 'product'
    when p ~ '(^|/)(locations?|areas?|service-areas?|areas-we-serve|cities|near-me)(/|$)' then 'location'
    when p ~ '(^|/)(lp|landing|offer|promo|special|campaign)(/|$)' then 'landing'
    when p ~ '(^|/)(services?|treatments?|what-we-do|solutions|conditions|therapies|our-services|practice-areas?)(/|$)' then 'service'
  end
  from (select sigmere.norm_path(p_path) p) x;
$$;

-- Stored type (owner or job) first, else the URL rule. Null = can't classify ("—").
create or replace function sigmere.page_type_of(p_site uuid, p_path text)
returns text language sql stable set search_path = sigmere, pg_temp as $$
  select coalesce((select type from sigmere.page_types where site_id = p_site and path = sigmere.norm_path(p_path)),
                  sigmere.page_type_auto(p_path));
$$;

-- Owner correction. p_type null = forget the correction and go back to detection.
create or replace function sigmere.set_page_type(p_site uuid, p_path text, p_type text)
returns void language plpgsql security definer set search_path = sigmere, pg_temp as $$
begin
  if not coalesce(sigmere.can_edit_site(p_site), false) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_type is null then
    delete from page_types where site_id = p_site and path = sigmere.norm_path(p_path) and detected_by = 'owner';
    return;
  end if;
  insert into page_types (site_id, path, type, role, detected_by, confirmed, updated_at)
  values (p_site, sigmere.norm_path(p_path), p_type, sigmere.page_role(p_type), 'owner', true, now())
  on conflict (site_id, path) do update
    set type = excluded.type, role = excluded.role, detected_by = 'owner', confirmed = true, updated_at = now();
end $$;
revoke all on function sigmere.set_page_type(uuid, text, text) from public, anon;
grant execute on function sigmere.set_page_type(uuid, text, text) to authenticated;

-- The detection job writes here (service role). Never overwrites a confirmed row.
create or replace function sigmere.save_detected_page_types(p_site uuid, p_rows jsonb)
returns int language sql security definer set search_path = sigmere, pg_temp as $$
  with ins as (
    insert into page_types (site_id, path, type, role, detected_by, confirmed, updated_at)
    select p_site, sigmere.norm_path(r->>'path'), r->>'type', sigmere.page_role(r->>'type'), r->>'by', false, now()
      from jsonb_array_elements(coalesce(p_rows, '[]')) r
     where r->>'type' is not null and r->>'by' in ('cms', 'content', 'behaviour')
    on conflict (site_id, path) do update
      set type = excluded.type, role = excluded.role, detected_by = excluded.detected_by, updated_at = now()
      where not page_types.confirmed
    returning 1
  )
  select count(*)::int from ins;
$$;
revoke all on function sigmere.save_detected_page_types(uuid, jsonb) from public, anon, authenticated;
grant execute on function sigmere.save_detected_page_types(uuid, jsonb) to service_role;

-- Pages people actually visit (last 90 days), with their current type and how it was decided. For Site health › Website.
create or replace function sigmere.site_pages(p_site uuid, p_limit int default 60)
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with pv as (
    select sigmere.norm_path(path) path, count(*) views
      from sigmere.events where site_id = p_site and type = 'pageview' and ts > now() - interval '90 days'
     group by 1 order by 2 desc limit least(greatest(p_limit, 1), 200)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'path', pv.path, 'views', pv.views,
           'type', coalesce(pt.type, sigmere.page_type_auto(pv.path)),
           'by', coalesce(pt.detected_by, case when sigmere.page_type_auto(pv.path) is not null then 'url' end),
           'confirmed', coalesce(pt.confirmed, false)) order by pv.views desc), '[]')
    from pv left join sigmere.page_types pt on pt.site_id = p_site and pt.path = pv.path;
$$;

-- For the detection job: paths by views, plus where form starts / booking clicks happen (behaviour).
create or replace function sigmere.page_type_inputs(p_site uuid)
returns jsonb language sql stable security definer set search_path = sigmere, pg_temp as $$
  select jsonb_build_object(
    'paths', (select coalesce(jsonb_agg(x.path order by x.n desc), '[]') from (
      select sigmere.norm_path(path) path, count(*) n from sigmere.events
       where site_id = p_site and type = 'pageview' and ts > now() - interval '90 days' group by 1 order by 2 desc limit 40) x),
    'starts', (select coalesce(jsonb_agg(x), '[]') from (
      select sigmere.norm_path(path) path, count(*) n, count(*) filter (where type = 'booking_click') booking from sigmere.events
       where site_id = p_site and type in ('form_start', 'booking_click') and ts > now() - interval '90 days' group by 1) x),
    'confirmed', (select coalesce(jsonb_agg(path), '[]') from sigmere.page_types where site_id = p_site and confirmed)
  );
$$;
revoke all on function sigmere.page_type_inputs(uuid) from public, anon, authenticated;
grant execute on function sigmere.page_type_inputs(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Drop-off: visitors grouped by which stages they reached (bit i = stage i in STAGES) and device,
-- with the evidence each reason rule needs. Money and reasons are worked out in the engine (journey.ts).
-- ---------------------------------------------------------------------------
create or replace function sigmere.report_dropoff(p_site uuid, p_from timestamptz, p_to timestamptz, p_f jsonb default '{}', p_kind text default 'service')
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with s as (select * from sigmere.f_sessions(p_site, p_from, p_to, p_f)),
  site as (
    select lower(coalesce(business_profile->'service_area'->'value'->>'city', city)) home_city,
           (select coalesce(array_agg(lower(t)), '{}') from jsonb_array_elements_text(coalesce(business_profile->'service_area'->'value'->'towns', '[]')) t) towns
      from sigmere.sites where id = p_site
  ),
  ev as (
    select e.visitor_id, e.session_id, e.ts, e.type, e.path, e.props, e.device, e.city,
           case when e.type in ('pageview', 'scroll') then sigmere.page_type_of(p_site, e.path) end ptype
      from sigmere.events e
     where e.site_id = p_site and e.ts >= p_from and e.ts < p_to + interval '1 day'
       and e.type <> 'heartbeat' and e.session_id in (select id from s)
  ),
  sv as (
    select visitor_id, (array_agg(device order by started_at))[1] dev,
           bool_or(pages > 1 or engaged_ms >= 10000) stayed,
           bool_and(engaged_ms < 2000 and pages <= 1) quick,
           max(coalesce(ended_at, started_at)) last_end
      from s group by visitor_id
  ),
  ve as (
    select visitor_id,
           bool_or(type = 'pageview' and ptype in ('service', 'landing', 'location', 'pricing')) saw_service,
           bool_or(type = 'pageview' and ptype = 'pricing') saw_pricing,
           bool_or(type = 'pageview' and ptype = 'product') saw_product,
           bool_or(type = 'pageview' and ptype = 'cart') saw_cart,
           bool_or(type = 'pageview' and ptype = 'checkout') saw_checkout,
           bool_or(type in ('form_start', 'tel_tap', 'sms_tap', 'whatsapp_tap', 'mailto_tap', 'booking_click')) started,
           bool_or(type = 'booking_confirm') confirmed,
           bool_or(type = 'web_vital' and device = 'phone' and nullif(props->>'lcp', '')::numeric > 3000) slow_phone,
           max(nullif(props->>'d', '')::numeric) filter (where type = 'scroll') max_scroll,
           bool_or(type = 'scroll' and nullif(props->>'d', '')::numeric >= 90 and ptype in ('service', 'landing', 'location')) deep_service,
           bool_or(type in ('rage_click', 'dead_click')) broken,
           (array_agg(props->>'s' order by ts desc) filter (where type in ('rage_click', 'dead_click')))[1] el,
           bool_or(type = 'form_start') fstart, bool_or(type = 'form_submit') fsubmit,
           (array_agg(props->>'fl' order by ts desc) filter (where type = 'form_field_exit'))[1] field,
           bool_or(type = 'booking_click') bclick,
           (array_agg(lower(city) order by ts) filter (where city is not null))[1] city,
           (array_agg(path order by ts) filter (where type = 'pageview'))[1:4] path
      from ev group by visitor_id
  ),
  lv as (
    select l.visitor_id,
           bool_or(l.status in ('booked', 'showed', 'won') or l.kind = 'booking') booked,
           bool_or(l.status = 'won') won, bool_or(l.kind = 'call') called,
           (array_agg(l.id order by l.ts desc))[1] lead_id
      from sigmere.f_leads(p_site, p_from, p_to + interval '7 days', '{}') l
     where not l.is_spam and l.dedupe_of is null and l.visitor_id in (select visitor_id from sv)
     group by l.visitor_id
  ),
  v as (
    select sv.visitor_id, sv.dev, sv.last_end, ve.el, ve.field, ve.path, lv.lead_id,
           (1
            | (case when sv.stayed then 2 else 0 end)
            | (case when p_kind = 'store' then
                 (case when ve.saw_product then 4 else 0 end) | (case when ve.saw_cart then 8 else 0 end)
                 | (case when ve.saw_checkout then 16 else 0 end) | (case when lv.won then 32 else 0 end)
               else
                 (case when ve.saw_service then 4 else 0 end) | (case when ve.saw_pricing then 8 else 0 end)
                 | (case when ve.started or lv.visitor_id is not null then 16 else 0 end)
                 | (case when lv.booked or ve.confirmed then 32 else 0 end)
               end)) mask,
           coalesce(ve.slow_phone, false) and sv.dev = 'phone' slow_phone,
           sv.quick and ve.max_scroll is null bot,
           sv.dev = 'phone' and coalesce(ve.max_scroll, 0) < 25 and not (sv.quick and ve.max_scroll is null) low_scroll,
           coalesce(ve.broken, false) broken,
           coalesce(ve.deep_service, false) and not coalesce(ve.saw_pricing, false) price_hunt,
           coalesce(ve.fstart, false) and not coalesce(ve.fsubmit, false) field_quit,
           coalesce(ve.bclick, false) and not coalesce(ve.confirmed, false) and lv.visitor_id is null booking_issue,
           ve.city is not null and array_length(site.towns, 1) > 0 and ve.city <> coalesce(site.home_city, '') and not (ve.city = any (site.towns)) outside,
           coalesce(lv.called, false) or exists (
             select 1 from sigmere.sessions o where o.site_id = p_site and o.visitor_id = sv.visitor_id
                and o.started_at > sv.last_end and o.started_at <= sv.last_end + interval '7 days') came_back
      from sv left join ve using (visitor_id) left join lv using (visitor_id) cross join site
  ),
  vl as (
    -- last stage reached = highest bit set (a bit that needs a page type implies that type was seen)
    select v.*, case when v.mask & 32 > 0 then 5 when v.mask & 16 > 0 then 4 when v.mask & 8 > 0 then 3
                     when v.mask & 4 > 0 then 2 when v.mask & 2 > 0 then 1 else 0 end last from v
  )
  select jsonb_build_object(
    'seen_types', (select coalesce(jsonb_agg(distinct case when ptype in ('landing', 'location') then 'service' else ptype end), '[]')
                     from ev where type = 'pageview' and ptype is not null),
    'groups', (select coalesce(jsonb_agg(x), '[]') from (
      select mask, dev, count(*) n,
             count(*) filter (where slow_phone) slow_phone, count(*) filter (where bot) bot,
             count(*) filter (where low_scroll) low_scroll, count(*) filter (where broken) broken,
             count(*) filter (where price_hunt) price_hunt, count(*) filter (where field_quit) field_quit,
             count(*) filter (where booking_issue) booking_issue, count(*) filter (where outside) outside,
             count(*) filter (where came_back) came_back
        from vl group by mask, dev) x),
    'top_el', (select coalesce(jsonb_object_agg(last, el), '{}') from (
      select last, mode() within group (order by el) el from vl where el is not null group by last) x),
    'top_field', (select coalesce(jsonb_object_agg(last, field), '{}') from (
      select last, mode() within group (order by field) field from vl where field is not null and field_quit group by last) x),
    'lcp_p75_phone', (select percentile_cont(0.75) within group (order by nullif(props->>'lcp', '')::numeric)
                        from ev where type = 'web_vital' and device = 'phone' and nullif(props->>'lcp', '')::numeric > 0),
    'examples', (select coalesce(jsonb_agg(x), '[]') from (
      select last, visitor_id, last_end at, coalesce(to_jsonb(path), '[]') path, lead_id from (
        select vl.*, row_number() over (partition by last order by last_end desc) rn from vl) y where rn <= 3) x)
  );
$$;

-- Common paths and Who gets credit: each customer's channels in order, up to the moment they reached out.
create or replace function sigmere.report_paths(p_site uuid, p_from timestamptz, p_to timestamptz, p_f jsonb default '{}')
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with l as (
    select * from sigmere.f_leads(p_site, p_from, p_to, p_f) where not is_spam and dedupe_of is null
     order by ts desc limit 3000
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', l.id, 'booked', l.status in ('booked', 'showed', 'won') or l.kind = 'booking', 'won', l.status = 'won',
           'value_cents', case when l.status = 'won' and l.outcome_source <> 'none' then l.value_cents end,
           'chans', coalesce((
             select jsonb_agg(coalesce(src.channel::text, 'direct') order by t.ts, t.position)
               from sigmere.touches t left join sigmere.sources src on src.id = t.source_id
              where t.site_id = p_site and t.visitor_id = l.visitor_id and t.ts <= l.ts), jsonb_build_array(l.channel)))), '[]')
    from l;
$$;

-- ---------------------------------------------------------------------------
-- Benchmarks: where each number comes from (04-benchmark-sources.md).
-- ---------------------------------------------------------------------------
alter table sigmere.benchmarks add column if not exists source_kind text
  check (source_kind in ('own', 'network', 'paidmedia', 'public', 'reference'));
alter table sigmere.benchmarks add column if not exists url text;
update sigmere.benchmarks set source_kind = case source
  when 'sigmere_network' then 'network' when 'paidmedia' then 'paidmedia' else 'public' end
 where source_kind is null;

grant execute on function sigmere.page_role(text), sigmere.norm_path(text), sigmere.page_type_auto(text),
  sigmere.page_type_of(uuid, text), sigmere.site_pages(uuid, int),
  sigmere.report_dropoff(uuid, timestamptz, timestamptz, jsonb, text), sigmere.report_paths(uuid, timestamptz, timestamptz, jsonb)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Nightly: detect page types from CMS hints, page content and behaviour (the app crawls; pg_cron calls it).
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net')
     and exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_extension where extname = 'supabase_vault') then
    perform cron.schedule('sigmere-page-types', '35 5 * * *', $job$
      select net.http_post(
        url := 'https://app.sigmere.com/api/jobs/page-types',
        headers := jsonb_build_object('authorization', 'Bearer ' || sigmere.cron_secret(), 'content-type', 'application/json'),
        body := '{}'::jsonb,
        timeout_milliseconds := 55000)
    $job$);
  end if;
end $$;
