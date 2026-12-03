-- Ingest test: sessionising, sources/touches, dedupe, repeated-spam, cross-device merge, grants.
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-0000000000d1');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select sigmere.create_workspace('Delta Dental') as ws \gset
insert into sigmere.sites (workspace_id, domain) values (:'ws', 'delta.ca') returning id as site \gset
-- authenticated users must not be able to call ingest directly
do $$ begin
  begin perform sigmere.ingest('{}'::jsonb); raise exception 'authenticated called ingest';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('test.site', :'site', false);
do $$
declare
  s uuid := current_setting('test.site')::uuid;
  t0 timestamptz := now() - interval '10 minutes';
  r jsonb; n int; x text; l1 uuid;
  src jsonb := '{"channel":"google_ads","platform":"google","click_id_type":"gclid","click_id":"abc","confidence":"confirmed","detected_by":"gclid"}';
begin
  -- Visitor 1, session 1: two pageviews + heartbeat + tel tap + form
  r := sigmere.ingest(jsonb_build_object('site_id', s, 'visitor_id', 'vis_one_aaaa', 'session_id', 'ses_one_aaaa',
    'consent_state', 'granted', 'device', 'phone', 'source', src,
    'events', jsonb_build_array(
      jsonb_build_object('ts', t0, 'type', 'pageview', 'path', '/'),
      jsonb_build_object('ts', t0 + interval '1 minute', 'type', 'pageview', 'path', '/book'),
      jsonb_build_object('ts', t0 + interval '2 minutes', 'type', 'heartbeat', 'props', '{"eng": 45000}'::jsonb),
      jsonb_build_object('ts', t0 + interval '3 minutes', 'type', 'tel_tap')),
    'leads', jsonb_build_array(
      jsonb_build_object('kind', 'call', 'ts', t0 + interval '3 minutes'),
      jsonb_build_object('kind', 'form', 'ts', t0 + interval '4 minutes', 'fields_safe', '{"first_name":"Ann"}'::jsonb,
                         'email_sha256', 'e1', 'phone_sha256', 'p1'))));
  assert r->>'events' = '4' and r->>'leads' = '2', 'counts ' || r::text;
  assert (select pages from sigmere.sessions where id = 'ses_one_aaaa') = 2, 'pages';
  assert (select engaged_ms from sigmere.sessions where id = 'ses_one_aaaa') = 45000, 'engaged';
  assert (select landing_path from sigmere.sessions where id = 'ses_one_aaaa') = '/', 'landing';
  assert (select status from sigmere.sites where id = s) = 'live', 'site live';
  -- Second batch, same session, source again → no second source/touch
  perform sigmere.ingest(jsonb_build_object('site_id', s, 'visitor_id', 'vis_one_aaaa', 'session_id', 'ses_one_aaaa', 'source', src,
    'events', jsonb_build_array(jsonb_build_object('ts', t0 + interval '5 minutes', 'type', 'pageview', 'path', '/thanks'))));
  assert (select count(*) from sigmere.sources where site_id = s) = 1, 'one source per session';
  assert (select count(*) from sigmere.touches where site_id = s) = 1, 'one touch per session';
  assert (select pages from sigmere.sessions where id = 'ses_one_aaaa') = 3, 'pages accumulate';
  assert (select first_touch_id is not null from sigmere.leads where kind = 'call' and site_id = s), 'lead has touch';
  -- Duplicate form within 24 h → dedupe_of set
  perform sigmere.ingest(jsonb_build_object('site_id', s, 'visitor_id', 'vis_one_aaaa', 'session_id', 'ses_one_aaaa',
    'events', '[]'::jsonb, 'leads', jsonb_build_array(jsonb_build_object('kind', 'form', 'ts', t0 + interval '6 minutes'))));
  select id into l1 from sigmere.leads where site_id = s and kind = 'form' order by ts limit 1;
  assert (select dedupe_of from sigmere.leads where site_id = s and kind = 'form' order by ts desc limit 1) = l1, 'dedupe';
  -- 4th form within an hour → spam 'repeated'
  perform sigmere.ingest(jsonb_build_object('site_id', s, 'visitor_id', 'vis_one_aaaa', 'session_id', 'ses_one_aaaa',
    'events', '[]'::jsonb, 'leads', jsonb_build_array(jsonb_build_object('kind', 'form', 'ts', t0 + interval '7 minutes'))));
  perform sigmere.ingest(jsonb_build_object('site_id', s, 'visitor_id', 'vis_one_aaaa', 'session_id', 'ses_one_aaaa',
    'events', '[]'::jsonb, 'leads', jsonb_build_array(jsonb_build_object('kind', 'form', 'ts', t0 + interval '8 minutes'))));
  assert (select spam_reason from sigmere.leads where site_id = s and kind = 'form' order by ts desc limit 1) = 'repeated', 'repeated spam';
  -- Visitor 2 on another device submits same email → merged into visitor 1
  perform sigmere.ingest(jsonb_build_object('site_id', s, 'visitor_id', 'vis_two_bbbb', 'session_id', 'ses_two_bbbb',
    'events', jsonb_build_array(jsonb_build_object('ts', now(), 'type', 'pageview', 'path', '/')),
    'leads', jsonb_build_array(jsonb_build_object('kind', 'form', 'ts', now(), 'email_sha256', 'e1'))));
  assert (select merged_into from sigmere.visitors where id = 'vis_two_bbbb') = 'vis_one_aaaa', 'cross-device merge';
  assert (select merged_into from sigmere.visitors where id = 'vis_one_aaaa') is null, 'older visitor stays';
  assert (select dedupe_of is not null from sigmere.leads where visitor_id = 'vis_two_bbbb'), 'email dedupe across devices';
  assert (select identity_hashes->>'email_sha256' from sigmere.visitors where id = 'vis_one_aaaa') = 'e1', 'hash stored';
end $$;
select 'Ingest tests passed' as result;
