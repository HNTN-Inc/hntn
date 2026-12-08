-- Bookings: booking clicks as soft leads (opt-in), never uploaded; GA4 bookings table is read-only to users.
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000b001'), ('00000000-0000-0000-0000-00000000b002');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000b001';
select sigmere.create_workspace('Bookings Physio') as ws \gset
insert into sigmere.sites (workspace_id, domain) values (:'ws', 'bookings-physio.ca') returning id as site \gset
reset role;
select set_config('test.site', :'site', false);

do $$
declare s uuid := current_setting('test.site')::uuid; ga uuid; t1 uuid; n int;
begin
  insert into sigmere.sources (site_id, channel, campaign_id, click_id_type, click_id) values (s, 'google_ads', 'c1', 'gclid', 'abc') returning id into ga;
  insert into sigmere.sessions (id, site_id, visitor_id, started_at, ended_at, landing_path, source_id, pages, engaged_ms, device) values
    ('s1', s, 'v1', now() - interval '3 days', now() - interval '3 days', '/', ga, 2, 30000, 'phone'),
    ('s2', s, 'v2', now() - interval '2 days', now() - interval '2 days', '/', ga, 2, 30000, 'phone');
  insert into sigmere.touches (site_id, visitor_id, session_id, source_id, ts) values (s, 'v1', 's1', ga, now() - interval '3 days') returning id into t1;
  insert into sigmere.events (site_id, visitor_id, session_id, ts, type, path, props, device) values
    (s, 'v1', 's1', now() - interval '3 days', 'booking_click', '/', '{}', 'phone'),
    (s, 'v1', 's1', now() - interval '3 days' + interval '2 minutes', 'booking_click', '/', '{}', 'phone'),  -- same visitor, same day: one lead
    (s, 'v2', 's2', now() - interval '2 days', 'booking_click', '/', '{}', 'phone');
  -- off by default: nothing happens
  n := sigmere.promote_booking_clicks(s, interval '90 days');
  assert n = 0, format('off: %s', n);
  assert not exists (select 1 from sigmere.leads where site_id = s), 'no soft leads while off';
end $$;

-- only an admin can switch it on
insert into auth.users values ('00000000-0000-0000-0000-00000000b003');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000b003';
do $$
begin
  perform sigmere.set_booking_clicks_as_leads(current_setting('test.site')::uuid, true);
  raise exception 'outsider switched it on';
exception when others then
  if sqlerrm = 'outsider switched it on' then raise; end if;
end $$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000b001';
do $$
declare s uuid := current_setting('test.site')::uuid; n int;
begin
  n := sigmere.set_booking_clicks_as_leads(s, true);
  assert n = 2, format('backfill: %s', n);
  -- users can read GA4 bookings but not write them
  begin
    insert into sigmere.ga4_bookings_daily (site_id, day, source, medium, channel, bookings, event_name) values (s, current_date, 'google', 'cpc', 'google_ads', 1, 'purchase');
    raise exception 'user wrote GA4 bookings';
  exception when insufficient_privilege then null;
  end;
  assert (select count(*) from sigmere.booking_clicks_by_channel(s, now() - interval '30 days', now())) = 1, 'clicks by channel';
  assert (select clicks from sigmere.booking_clicks_by_channel(s, now() - interval '30 days', now())) = 3, 'three clicks';
end $$;
reset role;

do $$
declare s uuid := current_setting('test.site')::uuid; n int;
begin
  assert (select count(*) from sigmere.leads where site_id = s and is_soft and kind = 'booking') = 2, 'two soft leads';
  assert (select last_touch_id is not null from sigmere.leads where site_id = s and visitor_id = 'v1'), 'touch linked';
  -- running again adds nothing
  n := sigmere.promote_booking_clicks(s, interval '90 days');
  assert n = 0, format('rerun: %s', n);
  -- never sent to Google Ads, never in accuracy
  assert not exists (select 1 from sigmere.loop_candidates(s, now() - interval '30 days')), 'soft leads not in loop';
  assert not exists (select 1 from sigmere.accuracy_leads(s, now() - interval '30 days')), 'soft leads not in accuracy';
  -- a real lead still is
  insert into sigmere.leads (site_id, visitor_id, session_id, kind, ts) values (s, 'v2', 's2', 'form', now() - interval '1 day');
  assert (select count(*) from sigmere.loop_candidates(s, now() - interval '30 days')) = 1, 'real lead in loop';
  -- one soft lead got an outcome: switching off keeps it, removes the other
  update sigmere.leads set status = 'booked' where site_id = s and is_soft and visitor_id = 'v1';
end $$;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000b001';
select sigmere.set_booking_clicks_as_leads(:'site', false) as removed \gset
reset role;
do $$
declare s uuid := current_setting('test.site')::uuid;
begin
  assert (select count(*) from sigmere.leads where site_id = s and is_soft) = 1, 'kept the one with an outcome';
  assert (select count(*) from sigmere.changes where site_id = s and kind = 'setting') = 2, 'both switches logged';
end $$;
\echo bookings.sql ok
