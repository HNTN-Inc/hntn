-- v2 batch 5: Customers tab counts, Dropped off, offline customers, campaigns, area map.
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000c5a1'), ('00000000-0000-0000-0000-00000000c5a3');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000c5a1';
select sigmere.create_workspace('Customers Plumbing') as ws \gset
insert into sigmere.sites (workspace_id, domain) values (:'ws', 'customers.ca') returning id as site \gset
reset role;
select set_config('test.site', :'site', false);

do $$
declare
  s uuid := current_setting('test.site')::uuid;
  ga uuid; org uuid; t1 uuid; t2 uuid; t3 uuid;
begin
  insert into sigmere.sources (site_id, channel, campaign_id) values (s, 'google_ads', 'c1') returning id into ga;
  insert into sigmere.sources (site_id, channel) values (s, 'google_organic') returning id into org;
  insert into sigmere.sessions (id, site_id, visitor_id, started_at, ended_at, landing_path, source_id, pages, engaged_ms, device, fsa_approx) values
    ('a1', s, 'va', now() - interval '5 days', now() - interval '5 days', '/', ga, 2, 30000, 'phone', 'L6J'),     -- won customer
    ('b1', s, 'vb', now() - interval '5 days', now() - interval '5 days', '/', org, 2, 30000, 'desktop', 'L6H'),  -- waiting
    ('c1', s, 'vc', now() - interval '4 days', now() - interval '4 days', '/', ga, 3, 60000, 'phone', 'M5V'),     -- started a form, left
    ('d1', s, 'vd', now() - interval '4 days', now() - interval '4 days', '/', ga, 1, 15000, 'phone', 'M5V'),     -- clicked book, left
    ('e1', s, 've', now() - interval '4 days', now() - interval '4 days', '/', org, 1, 15000, 'phone', null);     -- just looked
  insert into sigmere.events (site_id, visitor_id, session_id, ts, type, path, props, device) values
    (s, 'va', 'a1', now() - interval '5 days', 'pageview', '/', '{}', 'phone'),
    (s, 'vb', 'b1', now() - interval '5 days', 'pageview', '/', '{}', 'desktop'),
    (s, 'vc', 'c1', now() - interval '4 days', 'pageview', '/contact', '{}', 'phone'),
    (s, 'vc', 'c1', now() - interval '4 days' + interval '10 s', 'form_start', '/contact', '{"f":"c"}', 'phone'),
    (s, 'vd', 'd1', now() - interval '4 days', 'booking_click', '/', '{}', 'phone'),
    (s, 've', 'e1', now() - interval '4 days', 'pageview', '/', '{}', 'phone');
  insert into sigmere.touches (site_id, visitor_id, session_id, source_id, ts) values (s, 'va', 'a1', ga, now() - interval '5 days') returning id into t1;
  insert into sigmere.touches (site_id, visitor_id, session_id, source_id, ts) values (s, 'vb', 'b1', org, now() - interval '5 days') returning id into t2;
  insert into sigmere.leads (site_id, visitor_id, session_id, kind, ts, last_touch_id, first_touch_id, status, outcome_source, value_cents, fsa)
    values (s, 'va', 'a1', 'booking', now() - interval '5 days', t1, t1, 'won', 'owner', 45000, 'L6J');
  insert into sigmere.leads (site_id, visitor_id, session_id, kind, ts, last_touch_id, first_touch_id, status)
    values (s, 'vb', 'b1', 'form', now() - interval '5 days', t2, t2, 'new');
  insert into sigmere.ad_spend_daily (site_id, date, platform, campaign_id, campaign_name, spend_cents, clicks, platform_conversions) values
    (s, current_date - 5, 'google_ads', 'c1', 'Search – Oakville', 30000, 40, 6);
  insert into sigmere.geo_spend_daily (site_id, date, platform, campaign_id, geo_level, geo_code, spend_cents, impressions, clicks) values
    (s, current_date - 5, 'google_ads', 'c1', 'fsa', 'L6J', 10000, 100, 10),
    (s, current_date - 5, 'google_ads', 'c1', 'fsa', 'M5V', 20000, 200, 20);
end $$;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000c5a1';
do $$
declare
  s uuid := current_setting('test.site')::uuid;
  f timestamptz := now() - interval '30 days'; t timestamptz := now();
  c jsonb; d jsonb; k jsonb; a jsonb; r jsonb; new_id uuid;
begin
  c := sigmere.customer_counts(s, f, t);
  assert c = '{"all":2,"paid":1,"booked":1,"waiting":1,"dropped":2}', format('counts: %s', c);
  d := sigmere.report_dropped(s, f, t);
  assert (d->>'total')::int = 2, format('dropped: %s', d);
  assert (select array_agg(x->>'step' order by x->>'step') from jsonb_array_elements(d->'rows') x) = '{booking,form}', format('steps: %s', d);
  -- filters apply: only organic → nobody dropped
  assert (sigmere.report_dropped(s, f, t, '{"q":"organic"}')->>'total')::int = 0, 'dropped filtered';

  k := sigmere.report_campaigns(s, f, t);
  assert jsonb_array_length(k) = 1 and (k->0->>'leads')::int = 1 and (k->0->>'won')::int = 1 and (k->0->>'conv')::numeric = 6
         and k->0->>'name' = 'Search – Oakville', format('campaigns: %s', k);

  a := sigmere.report_areas(s, f, t);
  r := (select x from jsonb_array_elements(a->'rows') x where x->>'code' = 'M5V');
  assert (r->>'cents')::int = 20000 and (r->>'visits')::int = 2 and (r->>'won')::int = 0, format('M5V: %s', r);
  r := (select x from jsonb_array_elements(a->'rows') x where x->>'code' = 'L6J');
  assert (r->>'won')::int = 1 and (r->>'leads')::int = 1, format('L6J: %s', r);
  r := (select x from jsonb_array_elements(a->'rows') x where x->>'code' = 'L6H');
  assert (r->>'cents')::int = 0 and (r->>'leads')::int = 1, format('L6H: %s', r);
  assert (a->>'no_location')::int = 0 and (a->>'outcomes_known')::boolean and (a->'by_method'->>'form')::int = 1 and (a->'by_method'->>'tag')::int = 1, format('areas: %s', a);

  -- offline customer: counted, with its channel, and as paid
  new_id := sigmere.add_offline_customer(s, 'referral', '  Sam  ', current_date - 1, 'won', 30000, 'l6j 1a1');
  assert (select l.fields_safe->>'name' from sigmere.leads l where l.id = new_id) = 'Sam', 'offline name trimmed';
  assert (select fsa from sigmere.leads l where l.id = new_id) = 'L6J', 'offline fsa';
  c := sigmere.customer_counts(s, f, t);
  assert (c->>'all')::int = 3 and (c->>'paid')::int = 2, format('counts after offline: %s', c);
  assert exists (select 1 from sigmere.f_leads(s, f, t, '{}') x where x.id = new_id and x.channel = 'referral'), 'offline channel';
  begin
    perform sigmere.add_offline_customer(s, 'bogus', null, current_date, 'won', null);
    assert false, 'bad source accepted';
  exception when invalid_parameter_value then null;
  end;
end $$;

-- strangers can't add customers or see any of it
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000c5a3';
do $$
declare s uuid := current_setting('test.site')::uuid;
begin
  begin
    perform sigmere.add_offline_customer(s, 'walk_in', null, current_date, 'booked', null);
    assert false, 'stranger added a customer';
  exception when insufficient_privilege then null;
  end;
  assert sigmere.customer_counts(s, now() - interval '30 days', now()) = '{"all":0,"paid":0,"booked":0,"waiting":0,"dropped":0}', 'stranger counts';
  assert jsonb_array_length(sigmere.report_areas(s, now() - interval '30 days', now())->'rows') = 0, 'stranger areas';
end $$;
reset role;
select 'customers: ok';
