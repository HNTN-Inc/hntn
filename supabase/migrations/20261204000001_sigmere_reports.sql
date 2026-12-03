-- Phase 3: report functions (Overview, Sources, Website, Tracking stats) and alerts.
-- All report functions are SECURITY INVOKER: they run as the signed-in user, so RLS decides what
-- they can see. A site the user can't read simply returns zeros.
-- Counted leads = not spam, not a test, not a duplicate. Booked = booked, showed or won.

alter table sigmere.alerts add column if not exists detail text;
create unique index if not exists alerts_one_open on sigmere.alerts (site_id, kind) where resolved_at is null;

-- Manual monthly spend, pro-rated to a date range (by days of overlap), per platform.
create or replace function sigmere.spend_in_range(p_site uuid, p_from timestamptz, p_to timestamptz)
returns table (platform text, cents bigint) language sql stable security invoker set search_path = sigmere, pg_temp as $$
  select m.platform,
         round(sum(m.amount_cents::numeric
           * greatest(0, extract(epoch from (least(p_to, (m.month + interval '1 month')::timestamptz) - greatest(p_from, m.month::timestamptz))))
           / extract(epoch from ((m.month + interval '1 month')::timestamptz - m.month::timestamptz))))::bigint
    from sigmere.manual_spend m
   where m.site_id = p_site and m.month < p_to and (m.month + interval '1 month') > p_from
   group by m.platform;
$$;

create or replace function sigmere.report_overview(p_site uuid, p_from timestamptz, p_to timestamptz)
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with site as (select timezone from sigmere.sites where id = p_site),
  s as (select * from sigmere.sessions where site_id = p_site and started_at >= p_from and started_at < p_to),
  l as (
    select l.*, coalesce(src.channel::text, 'direct') as channel
      from sigmere.leads l
      left join sigmere.touches t on t.id = l.last_touch_id
      left join sigmere.sources src on src.id = t.source_id
     where l.site_id = p_site and l.ts >= p_from and l.ts < p_to and not l.is_test
  ),
  good as (select * from l where not is_spam and dedupe_of is null),
  reach as (
    select count(distinct session_id) n from sigmere.events
     where site_id = p_site and ts >= p_from and ts < p_to
       and type in ('form_start', 'tel_tap', 'sms_tap', 'whatsapp_tap', 'mailto_tap', 'booking_click')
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
    'spend_cents', (select sum(cents) from sigmere.spend_in_range(p_site, p_from, p_to)),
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

create or replace function sigmere.report_sources(p_site uuid, p_from timestamptz, p_to timestamptz)
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with s as (
    select s.id, coalesce(src.channel::text, 'direct') channel, src.platform
      from sigmere.sessions s left join sigmere.sources src on src.id = s.source_id
     where s.site_id = p_site and s.started_at >= p_from and s.started_at < p_to
  ),
  good as (
    select l.*, coalesce(src.channel::text, 'direct') channel
      from sigmere.leads l
      left join sigmere.touches t on t.id = l.last_touch_id
      left join sigmere.sources src on src.id = t.source_id
     where l.site_id = p_site and l.ts >= p_from and l.ts < p_to and not l.is_test and not l.is_spam and l.dedupe_of is null
  ),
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
    'spend', (select coalesce(jsonb_object_agg(platform, cents), '{}') from sigmere.spend_in_range(p_site, p_from, p_to))
  );
$$;

create or replace function sigmere.report_website(p_site uuid, p_from timestamptz, p_to timestamptz)
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with s as (select * from sigmere.sessions where site_id = p_site and started_at >= p_from and started_at < p_to),
  ev as (select * from sigmere.events where site_id = p_site and ts >= p_from and ts < p_to and type <> 'heartbeat'),
  good as (
    select session_id from sigmere.leads
     where site_id = p_site and ts >= p_from and ts < p_to and not is_test and not is_spam and dedupe_of is null
  ),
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

-- Facts the tracking check needs from what the tag has seen.
create or replace function sigmere.check_stats(p_site uuid)
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with s30 as (select id from sigmere.sessions where site_id = p_site and started_at > now() - interval '30 days'),
  l90 as (select status from sigmere.leads where site_id = p_site and ts > now() - interval '90 days' and not is_test and not is_spam and dedupe_of is null),
  vit as (select (props->>'lcp')::numeric lcp from sigmere.events where site_id = p_site and ts > now() - interval '30 days' and type = 'web_vital' and device = 'phone' and (props->>'lcp')::numeric > 0)
  select jsonb_build_object(
    'seenPaths', (select coalesce(jsonb_agg(distinct path), '[]') from sigmere.events where site_id = p_site and type = 'pageview' and ts > now() - interval '30 days' and path is not null),
    'lastSeenAt', (select greatest(last_heartbeat_at, (select max(ts) from sigmere.events where site_id = p_site and ts > now() - interval '30 days')) from sigmere.sites where id = p_site),
    'consentGap', (select case when count(*) = 0 then null else
        (count(*) filter (where e.consent_state <> 'granted'))::numeric / count(*) end
        from (select distinct on (session_id) session_id, consent_state from sigmere.events
               where site_id = p_site and ts > now() - interval '30 days' and type = 'pageview' order by session_id, ts) e),
    'leads90', (select count(*) from l90),
    'leadsWithOutcome90', (select count(*) from l90 where status <> 'new'),
    'phoneLcpP75', (select case when count(*) >= 20 then percentile_cont(0.75) within group (order by lcp) end from vit)
  );
$$;

-- ---------------------------------------------------------------------------
-- Alerts (spec §7.7). Opened and resolved hourly; one open alert per kind per site.
-- Email delivery needs RESEND_API_KEY; until then alerts show in the app.
-- Alerts that need Google Ads (upload failures, spend with 0 leads from ads) arrive in Phase 4.
-- ---------------------------------------------------------------------------
create or replace function sigmere.open_alert(p_site uuid, p_kind text, p_sev text, p_title text, p_detail text)
returns void language sql security definer set search_path = sigmere, pg_temp as $$
  insert into sigmere.alerts (site_id, kind, severity, title, detail) values (p_site, p_kind, p_sev, p_title, p_detail)
  on conflict (site_id, kind) where resolved_at is null do update set title = excluded.title, detail = excluded.detail, severity = excluded.severity;
$$;

create or replace function sigmere.resolve_alert(p_site uuid, p_kind text)
returns void language sql security definer set search_path = sigmere, pg_temp as $$
  update sigmere.alerts set resolved_at = now() where site_id = p_site and kind = p_kind and resolved_at is null;
$$;

create or replace function sigmere.compute_alerts()
returns int language plpgsql security definer set search_path = sigmere, pg_temp as $$
declare
  s record;
  cur int; base numeric; spend bigint; started int; sent int;
  cpb_now numeric; cpb_prev numeric; b_now int; b_prev int; sp_now bigint; sp_prev bigint;
  n int := 0;
begin
  for s in select id, status, created_at from sigmere.sites where status <> 'waiting_for_tag' loop
    -- tag silent 24 h
    if s.status = 'silent' then
      perform sigmere.open_alert(s.id, 'tag_silent', 'critical', 'Your tag has gone quiet', 'Nothing received from your site in 24 hours. Leads may not be counted.');
      n := n + 1;
    else
      perform sigmere.resolve_alert(s.id, 'tag_silent');
    end if;

    -- leads down vs normal: last 7 days vs the average of the 4 weeks before
    select count(*) into cur from sigmere.leads where site_id = s.id and ts > now() - interval '7 days' and not is_test and not is_spam and dedupe_of is null;
    select count(*) / 4.0 into base from sigmere.leads where site_id = s.id and ts <= now() - interval '7 days' and ts > now() - interval '35 days' and not is_test and not is_spam and dedupe_of is null;
    if base >= 3 and cur < base * 0.5 and s.created_at < now() - interval '35 days' then
      perform sigmere.open_alert(s.id, 'leads_down', 'high', 'Leads are down',
        format('%s leads in the last 7 days, against about %s a week normally.', cur, round(base)));
      n := n + 1;
    elsif base < 3 or cur >= base * 0.75 then
      perform sigmere.resolve_alert(s.id, 'leads_down');
    end if;

    -- spend with 0 leads (entered spend, this month, from day 10)
    select sum(amount_cents) into spend from sigmere.manual_spend where site_id = s.id and month = date_trunc('month', now())::date;
    select count(*) into cur from sigmere.leads where site_id = s.id and ts >= date_trunc('month', now()) and not is_test and not is_spam and dedupe_of is null;
    if coalesce(spend, 0) > 0 and cur = 0 and extract(day from now()) >= 10 then
      perform sigmere.open_alert(s.id, 'spend_no_leads', 'high', 'Spending with no leads this month', format('$%s spent this month and no leads yet.', round(spend / 100.0)));
      n := n + 1;
    else
      perform sigmere.resolve_alert(s.id, 'spend_no_leads');
    end if;

    -- forms started but never sent (possible broken form), last 7 days
    select count(distinct session_id) filter (where type = 'form_start'), count(distinct session_id) filter (where type = 'form_submit')
      into started, sent
      from sigmere.events where site_id = s.id and ts > now() - interval '7 days' and type in ('form_start', 'form_submit');
    if started >= 10 and sent = 0 then
      perform sigmere.open_alert(s.id, 'form_errors', 'high', 'People start your form but none send it', format('%s people started a form in 7 days and none sent it. It may be broken.', started));
      n := n + 1;
    elsif sent > 0 then
      perform sigmere.resolve_alert(s.id, 'form_errors');
    end if;

    -- cost per booked job up 25%+ (last 30 days vs the 30 before; needs entered spend and 3+ booked in each)
    select coalesce(sum(cents), 0) into sp_now from sigmere.spend_in_range(s.id, now() - interval '30 days', now());
    select coalesce(sum(cents), 0) into sp_prev from sigmere.spend_in_range(s.id, now() - interval '60 days', now() - interval '30 days');
    select count(*) filter (where ts > now() - interval '30 days'), count(*) filter (where ts <= now() - interval '30 days')
      into b_now, b_prev
      from sigmere.leads where site_id = s.id and ts > now() - interval '60 days' and status in ('booked', 'showed', 'won') and not is_test and not is_spam and dedupe_of is null;
    if sp_now > 0 and sp_prev > 0 and b_now >= 3 and b_prev >= 3 then
      cpb_now := sp_now::numeric / b_now; cpb_prev := sp_prev::numeric / b_prev;
      if cpb_now >= cpb_prev * 1.25 then
        perform sigmere.open_alert(s.id, 'cost_per_booked_up', 'medium', 'Cost per booked job is up',
          format('$%s per booked job in the last 30 days, up from $%s.', round(cpb_now / 100), round(cpb_prev / 100)));
        n := n + 1;
      else
        perform sigmere.resolve_alert(s.id, 'cost_per_booked_up');
      end if;
    end if;
  end loop;
  return n;
end $$;

revoke all on function sigmere.open_alert(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function sigmere.resolve_alert(uuid, text) from public, anon, authenticated;
revoke all on function sigmere.compute_alerts() from public, anon, authenticated;
grant execute on function sigmere.report_overview(uuid, timestamptz, timestamptz) to authenticated;
grant execute on function sigmere.report_sources(uuid, timestamptz, timestamptz) to authenticated;
grant execute on function sigmere.report_website(uuid, timestamptz, timestamptz) to authenticated;
grant execute on function sigmere.check_stats(uuid) to authenticated, service_role;
grant execute on function sigmere.spend_in_range(uuid, timestamptz, timestamptz) to authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'sigmere-alerts';
    perform cron.schedule('sigmere-alerts', '12 * * * *', 'select sigmere.compute_alerts()');
  end if;
end $$;

-- Tag activity for the heartbeat log: events and sessions per day, last 14 days (site time zone).
create or replace function sigmere.tag_activity(p_site uuid)
returns jsonb language sql stable security invoker set search_path = sigmere, pg_temp as $$
  with tz as (select timezone from sigmere.sites where id = p_site),
  days as (select generate_series((now() at time zone (select timezone from tz))::date - 13, (now() at time zone (select timezone from tz))::date, '1 day')::date d)
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', d,
    'events', (select count(*) from sigmere.events e where e.site_id = p_site and e.ts > now() - interval '15 days' and (e.ts at time zone (select timezone from tz))::date = d),
    'sessions', (select count(*) from sigmere.sessions s where s.site_id = p_site and s.started_at > now() - interval '15 days' and (s.started_at at time zone (select timezone from tz))::date = d)
  ) order by d desc), '[]') from days;
$$;
grant execute on function sigmere.tag_activity(uuid) to authenticated;

-- "Send test lead": after the marked test lead is confirmed, its visit is removed so it never
-- counts as a visit. The lead itself stays (is_test = true, never counted) as proof the path works.
create or replace function sigmere.retract_test_visit(p_site uuid, p_visitor text)
returns void language plpgsql security definer set search_path = sigmere, pg_temp as $$
declare src uuid[];
begin
  if not exists (select 1 from sigmere.leads where site_id = p_site and visitor_id = p_visitor and is_test) then
    raise exception 'not a test visitor';
  end if;
  select array_agg(source_id) into src from sigmere.touches where site_id = p_site and visitor_id = p_visitor;
  update sigmere.leads set first_touch_id = null, last_touch_id = null where site_id = p_site and visitor_id = p_visitor;
  delete from sigmere.events where site_id = p_site and visitor_id = p_visitor;
  delete from sigmere.touches where site_id = p_site and visitor_id = p_visitor;
  delete from sigmere.sessions where site_id = p_site and visitor_id = p_visitor;
  delete from sigmere.visitors where site_id = p_site and id = p_visitor;
  delete from sigmere.sources where id = any(coalesce(src, '{}'));
end $$;
revoke all on function sigmere.retract_test_visit(uuid, text) from public, anon, authenticated;
grant execute on function sigmere.retract_test_visit(uuid, text), sigmere.open_alert(uuid, text, text, text, text),
  sigmere.resolve_alert(uuid, text), sigmere.compute_alerts() to service_role;
