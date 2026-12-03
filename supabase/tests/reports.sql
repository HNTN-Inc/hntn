-- Report functions + alerts. Numbers here are hand-checked.
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-0000000000e1'), ('00000000-0000-0000-0000-0000000000e2');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select sigmere.create_workspace('Report Plumbing') as ws \gset
insert into sigmere.sites (workspace_id, domain, timezone) values (:'ws', 'reports.ca', 'America/Toronto') returning id as site \gset
reset role;
select set_config('test.site', :'site', false);

do $$
declare
  s uuid := current_setting('test.site')::uuid;
  g uuid; d uuid; t1 uuid; t2 uuid;
begin
  update sigmere.sites set status = 'live', created_at = now() - interval '60 days' where id = s;
  insert into sigmere.sources (site_id, channel) values (s, 'google_maps') returning id into g;
  insert into sigmere.sources (site_id, channel) values (s, 'direct') returning id into d;
  -- 4 sessions in the last 30 days: 3 from Google Maps (2 engaged), 1 direct
  insert into sigmere.sessions (id, site_id, visitor_id, started_at, landing_path, source_id, pages, engaged_ms, device) values
    ('s1', s, 'v1', now() - interval '2 days', '/', g, 3, 40000, 'phone'),
    ('s2', s, 'v2', now() - interval '3 days', '/', g, 1, 2000, 'phone'),
    ('s3', s, 'v3', now() - interval '4 days', '/plumbing', g, 2, 15000, 'desktop'),
    ('s4', s, 'v4', now() - interval '5 days', '/', d, 1, 1000, 'desktop'),
    ('old', s, 'v9', now() - interval '45 days', '/', d, 1, 1000, 'desktop');
  insert into sigmere.touches (site_id, visitor_id, session_id, source_id, ts) values (s, 'v1', 's1', g, now() - interval '2 days') returning id into t1;
  insert into sigmere.touches (site_id, visitor_id, session_id, source_id, ts) values (s, 'v3', 's3', g, now() - interval '4 days') returning id into t2;
  -- leads: 2 real (1 won $900 by owner), 1 spam, 1 duplicate, 1 test
  insert into sigmere.leads (site_id, visitor_id, session_id, kind, ts, last_touch_id, status, outcome_source, value_cents) values
    (s, 'v1', 's1', 'call', now() - interval '2 days', t1, 'won', 'owner', 90000),
    (s, 'v3', 's3', 'form', now() - interval '4 days', t2, 'new', 'none', null);
  insert into sigmere.leads (site_id, kind, ts, is_spam) values (s, 'form', now() - interval '1 day', true);
  insert into sigmere.leads (site_id, kind, ts, dedupe_of) select s, 'call', now() - interval '2 days', id from sigmere.leads where session_id = 's1';
  insert into sigmere.leads (site_id, kind, ts, is_test) values (s, 'form', now() - interval '1 day', true);
  insert into sigmere.events (site_id, visitor_id, session_id, ts, type, path, props, device) values
    (s, 'v1', 's1', now() - interval '2 days', 'tel_tap', '/', '{}', 'phone'),
    (s, 'v3', 's3', now() - interval '4 days', 'form_start', '/plumbing', '{"f":"quote"}', 'desktop'),
    (s, 'v3', 's3', now() - interval '4 days', 'form_submit', '/plumbing', '{"f":"quote"}', 'desktop'),
    (s, 'v2', 's2', now() - interval '3 days', 'form_start', '/', '{"f":"quote"}', 'phone'),
    (s, 'v2', 's2', now() - interval '3 days', 'form_field_exit', '/', '{"f":"quote","fl":"phone"}', 'phone'),
    (s, 'v2', 's2', now() - interval '3 days', 'js_error', '/', '{"m":"x is undefined"}', 'phone'),
    (s, 'v2', 's2', now() - interval '3 days', 'pageview', '/', '{}', 'phone'),
    (s, 'v1', 's1', now() - interval '2 days', 'web_vital', '/', '{"lcp":2000,"inp":100,"cls":0.01}', 'phone');
  -- $300 entered for this month's Google Ads
  insert into sigmere.manual_spend (site_id, month, platform, amount_cents) values (s, date_trunc('month', now())::date, 'google_ads', 30000);
end $$;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
do $$
declare
  s uuid := current_setting('test.site')::uuid;
  o jsonb; src jsonb; w jsonb; c jsonb; sp bigint;
begin
  o := sigmere.report_overview(s, now() - interval '30 days', now());
  assert (o->>'visits')::int = 4, format('visits %s', o->>'visits');
  assert (o->>'engaged')::int = 2, format('engaged %s', o->>'engaged');
  assert (o->>'reached_out')::int = 3, format('reached_out %s', o->>'reached_out');
  assert (o->>'leads')::int = 2, 'spam, duplicates and tests are not leads';
  assert (o->>'booked')::int = 1 and (o->>'won')::int = 1, 'won counts as booked';
  assert (o->>'won_cents')::bigint = 90000, 'won $ from the owner is real revenue';
  assert (o->>'spam_blocked')::int = 1 and (o->>'duplicates_removed')::int = 1, 'what Sigmere did';
  assert (o->'by_channel'->0->>'channel') = 'google_maps' and (o->'by_channel'->0->>'leads')::int = 2, 'by channel';
  assert jsonb_array_length(o->'by_hour') = 24 and jsonb_array_length(o->'by_dow') = 7, 'hour/day shapes';
  assert (o->>'spend_cents')::bigint > 0 and (o->>'spend_cents')::bigint <= 30000, 'spend is pro-rated';

  -- a full month range gets the whole month's spend
  select cents into sp from sigmere.spend_in_range(s, date_trunc('month', now()), date_trunc('month', now()) + interval '1 month');
  assert sp = 30000, format('full month spend %s', sp);

  src := sigmere.report_sources(s, now() - interval '30 days', now());
  assert (src->'channels'->0->>'channel') = 'google_maps' and (src->'channels'->0->>'visits')::int = 3, 'sources visits';
  assert (src->'spend'->>'google_ads')::bigint > 0, 'sources spend';

  w := sigmere.report_website(s, now() - interval '30 days', now());
  assert (w->'forms'->0->>'started')::int = 2 and (w->'forms'->0->>'sent')::int = 1, 'form start → send';
  assert (w->'forms'->0->'drop_fields'->0->>'field') = 'phone', 'field drop-off';
  assert (w->'errors'->0->>'message') = 'x is undefined', 'js errors';
  assert (w->'speed'->>'n')::int = 1, 'phone vitals';

  c := sigmere.check_stats(s);
  assert (c->>'leads90')::int = 2 and (c->>'leadsWithOutcome90')::int = 1, 'check stats leads';

  -- another user sees nothing through the same functions
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e2', true);
  o := sigmere.report_overview(s, now() - interval '30 days', now());
  assert (o->>'visits')::int = 0 and (o->>'leads')::int = 0, 'RLS: other users get zeros';
end $$;
reset role;

-- Alerts open and resolve
do $$
declare s uuid := current_setting('test.site')::uuid; n int;
begin
  update sigmere.sites set status = 'silent' where id = s;
  perform sigmere.compute_alerts();
  perform sigmere.compute_alerts(); -- idempotent: still one open alert
  select count(*) into n from sigmere.alerts where site_id = s and kind = 'tag_silent' and resolved_at is null;
  assert n = 1, format('tag_silent open alerts %s', n);
  update sigmere.sites set status = 'live' where id = s;
  perform sigmere.compute_alerts();
  select count(*) into n from sigmere.alerts where site_id = s and kind = 'tag_silent' and resolved_at is null;
  assert n = 0, 'tag_silent resolved';
  -- 12 form starts, no sends → form alert
  insert into sigmere.events (site_id, visitor_id, session_id, ts, type, props)
    select s, 'fv' || i, 'fs' || i, now() - interval '1 hour', 'form_start', '{"f":"quote"}' from generate_series(1, 12) i;
  delete from sigmere.events where site_id = s and type = 'form_submit';
  perform sigmere.compute_alerts();
  select count(*) into n from sigmere.alerts where site_id = s and kind = 'form_errors' and resolved_at is null;
  assert n = 1, 'form_errors opened';
end $$;
\echo reports.sql OK
do $$
declare s uuid := current_setting('test.site')::uuid; n int; a jsonb;
begin
  insert into sigmere.sessions (id, site_id, visitor_id, started_at) values ('tsess', s, 'tvis', now());
  insert into sigmere.events (site_id, visitor_id, session_id, ts, type) values (s, 'tvis', 'tsess', now(), 'pageview');
  begin perform sigmere.retract_test_visit(s, 'tvis'); raise exception 'retracted a real visitor';
  exception when raise_exception then if sqlerrm <> 'not a test visitor' then raise; end if; end;
  insert into sigmere.leads (site_id, visitor_id, session_id, kind, is_test) values (s, 'tvis', 'tsess', 'form', true);
  perform sigmere.retract_test_visit(s, 'tvis');
  select count(*) into n from sigmere.sessions where site_id = s and visitor_id = 'tvis'; assert n = 0, 'test visit removed';
  select count(*) into n from sigmere.leads where site_id = s and visitor_id = 'tvis' and is_test; assert n = 1, 'test lead kept as proof';
  a := sigmere.tag_activity(s); assert jsonb_array_length(a) = 14, 'tag activity 14 days';
end $$;
\echo retract/activity OK
