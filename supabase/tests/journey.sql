-- v2 Journey Map: page types (auto + owner), drop-off groups, common paths.
\set ON_ERROR_STOP 1
\set fixtures `cat supabase/tests/page_types.json`
insert into auth.users values ('00000000-0000-0000-0000-00000000e1a1'), ('00000000-0000-0000-0000-00000000e1a3');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e1a1';
select sigmere.create_workspace('Journey Physio') as ws \gset
insert into sigmere.sites (workspace_id, domain) values (:'ws', 'journey.ca') returning id as site \gset
reset role;
select set_config('test.site', :'site', false);
select set_config('test.fixtures', :'fixtures', false);
update sigmere.sites set city = 'Langley',
  business_profile = '{"service_area":{"value":{"city":"Langley","towns":["Surrey","Aldergrove"]}}}' where id = :'site';

-- URL rules agree with the engine (packages/sigmere/src/pages.ts)
do $$
declare r jsonb;
begin
  for r in select * from jsonb_array_elements(current_setting('test.fixtures')::jsonb) loop
    assert sigmere.page_type_auto(r->>0) is not distinct from r->>1, format('page_type_auto(%s) = %s, want %s', r->>0, sigmere.page_type_auto(r->>0), r->>1);
  end loop;
end $$;

do $$
declare
  s uuid := current_setting('test.site')::uuid;
  ga uuid;
  t1 uuid;
begin
  insert into sigmere.sources (site_id, channel) values (s, 'google_ads') returning id into ga;
  insert into sigmere.sessions (id, site_id, visitor_id, started_at, ended_at, landing_path, source_id, pages, engaged_ms, device) values
    ('s1', s, 'v1', now() - interval '3 days', now() - interval '3 days', '/', ga, 1, 1000, 'phone'),          -- bot
    ('s2', s, 'v2', now() - interval '3 days', now() - interval '3 days', '/', ga, 2, 20000, 'phone'),         -- read a service page to the end, left
    ('s3', s, 'v3', now() - interval '3 days', now() - interval '3 days', '/services/physio', ga, 3, 60000, 'desktop'), -- quit the form at Phone
    ('s4', s, 'v4', now() - interval '3 days', now() - interval '3 days', '/services/physio', ga, 2, 30000, 'desktop'), -- booked
    ('s5', s, 'v5', now() - interval '3 days', now() - interval '3 days', '/langley-physio', ga, 1, 15000, 'phone'),     -- untyped page until the owner says
    ('s6', s, 'v6', now() - interval '3 days', now() - interval '3 days', '/', ga, 1, 12000, 'desktop'),
    ('s6b', s, 'v6', now() - interval '1 day', now() - interval '1 day', '/', null, 1, 5000, 'desktop');      -- v6 came back
  insert into sigmere.events (site_id, visitor_id, session_id, ts, type, path, props, device, city) values
    (s, 'v1', 's1', now() - interval '3 days', 'pageview', '/', '{}', 'phone', 'Langley'),
    (s, 'v2', 's2', now() - interval '3 days', 'pageview', '/', '{}', 'phone', 'Vancouver'),
    (s, 'v2', 's2', now() - interval '3 days' + interval '5 s', 'pageview', '/services/physio', '{}', 'phone', 'Vancouver'),
    (s, 'v2', 's2', now() - interval '3 days' + interval '20 s', 'scroll', '/services/physio', '{"d":95}', 'phone', 'Vancouver'),
    (s, 'v3', 's3', now() - interval '3 days', 'pageview', '/services/physio', '{}', 'desktop', 'Surrey'),
    (s, 'v3', 's3', now() - interval '3 days' + interval '10 s', 'pageview', '/pricing', '{}', 'desktop', 'Surrey'),
    (s, 'v3', 's3', now() - interval '3 days' + interval '20 s', 'form_start', '/contact', '{"f":"contact"}', 'desktop', 'Surrey'),
    (s, 'v3', 's3', now() - interval '3 days' + interval '30 s', 'form_field_exit', '/contact', '{"f":"contact","fl":"Phone"}', 'desktop', 'Surrey'),
    (s, 'v4', 's4', now() - interval '3 days', 'pageview', '/services/physio', '{}', 'desktop', 'Langley'),
    (s, 'v4', 's4', now() - interval '3 days' + interval '10 s', 'pageview', '/book', '{}', 'desktop', 'Langley'),
    (s, 'v5', 's5', now() - interval '3 days', 'pageview', '/langley-physio', '{}', 'phone', 'Langley'),
    (s, 'v6', 's6', now() - interval '3 days', 'pageview', '/', '{}', 'desktop', 'Langley');
  insert into sigmere.touches (site_id, visitor_id, session_id, source_id, ts) values (s, 'v4', 's4', ga, now() - interval '3 days') returning id into t1;
  insert into sigmere.leads (site_id, visitor_id, session_id, kind, ts, last_touch_id, first_touch_id, status)
    values (s, 'v4', 's4', 'booking', now() - interval '3 days' + interval '1 min', t1, t1, 'booked');
end $$;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e1a1';
do $$
declare
  s uuid := current_setting('test.site')::uuid;
  d jsonb; g jsonb; p jsonb;
  -- window ends 2 days ago, so v6's return visit (1 day ago) is after it
  f timestamptz := now() - interval '30 days'; t timestamptz := now() - interval '2 days';
begin
  -- untyped page is "—" until the owner sets it; the owner's word sticks
  p := sigmere.site_pages(s);
  assert (select r->>'type' from jsonb_array_elements(p) r where r->>'path' = '/langley-physio') is null, format('untyped: %s', p);
  perform sigmere.set_page_type(s, '/Langley-Physio/', 'service');
  assert sigmere.page_type_of(s, '/langley-physio') = 'service', 'owner type';
  p := sigmere.site_pages(s);
  assert (select (r->>'confirmed')::boolean from jsonb_array_elements(p) r where r->>'path' = '/langley-physio'), 'confirmed';

  d := sigmere.report_dropoff(s, f, t);
  assert d->'seen_types' @> '["service","pricing","home"]', format('seen: %s', d->'seen_types');
  -- v1: landed only (1); v2: stayed + service (7); v3: stayed, service, pricing, started (31); v4: booked (55: no pricing);
  -- v5: stayed + service (owner-typed) (7); v6: stayed (3)
  assert (select sum((x->>'n')::int) from jsonb_array_elements(d->'groups') x) = 6, format('groups: %s', d->'groups');
  g := (select x from jsonb_array_elements(d->'groups') x where (x->>'mask')::int = 1);
  assert (g->>'bot')::int = 1 and (g->>'n')::int = 1, format('bot: %s', g);
  g := (select x from jsonb_array_elements(d->'groups') x where (x->>'mask')::int = 7 and x->>'dev' = 'phone');
  assert (g->>'n')::int = 2 and (g->>'price_hunt')::int = 1 and (g->>'outside')::int = 1, format('service readers: %s', g);
  g := (select x from jsonb_array_elements(d->'groups') x where (x->>'mask')::int = 31);
  assert (g->>'field_quit')::int = 1 and (g->>'outside')::int = 0, format('form: %s', g);
  assert d->'top_field'->>'4' = 'Phone', format('top field: %s', d->'top_field');
  g := (select x from jsonb_array_elements(d->'groups') x where (x->>'mask')::int = 55);
  assert (g->>'n')::int = 1, format('booked: %s', d->'groups');
  g := (select x from jsonb_array_elements(d->'groups') x where (x->>'mask')::int = 3);
  assert (g->>'came_back')::int = 1, format('came back: %s', g);
  assert jsonb_array_length(d->'examples') = 6, 'examples';

  -- filters apply (only phones)
  d := sigmere.report_dropoff(s, f, t, '{"dev":"phone"}');
  assert (select sum((x->>'n')::int) from jsonb_array_elements(d->'groups') x) = 3, 'phones only';

  p := sigmere.report_paths(s, f, t);
  assert jsonb_array_length(p) = 1 and p->0->'chans' = '["google_ads"]' and (p->0->>'booked')::boolean, format('paths: %s', p);
end $$;

-- strangers can't read or retype pages
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e1a3';
do $$
declare s uuid := current_setting('test.site')::uuid;
begin
  begin
    perform sigmere.set_page_type(s, '/', 'blog');
    assert false, 'stranger retyped a page';
  exception when insufficient_privilege then null;
  end;
  assert (select count(*) from sigmere.page_types where site_id = s) = 0, 'stranger sees page types';
end $$;

-- the job never overwrites the owner
reset role;
do $$
declare s uuid := current_setting('test.site')::uuid;
begin
  assert sigmere.save_detected_page_types(s, '[{"path":"/langley-physio","type":"blog","by":"content"},{"path":"/x","type":"faq","by":"content"},{"path":"/y","type":"faq","by":"owner"}]') = 1, 'one saved';
  assert sigmere.page_type_of(s, '/langley-physio') = 'service', 'owner kept';
  assert sigmere.page_type_of(s, '/x') = 'faq', 'content type saved';
  assert sigmere.page_type_of(s, '/y') is null, 'job cannot claim to be the owner';
end $$;
select 'journey: ok';
