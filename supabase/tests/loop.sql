-- Money loop: secrets, candidates, spend precedence, loop health.
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-0000000000f1'), ('00000000-0000-0000-0000-0000000000f2');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
select sigmere.create_workspace('Loop Plumbing') as ws \gset
insert into sigmere.sites (workspace_id, domain) values (:'ws', 'loop.ca') returning id as site \gset
reset role;
select set_config('test.site', :'site', false), set_config('test.ws', :'ws', false);

do $$
declare
  s uuid := current_setting('test.site')::uuid; w uuid := current_setting('test.ws')::uuid;
  c uuid; g uuid; t uuid; l1 uuid; l2 uuid; r record; h jsonb; sp bigint;
begin
  -- secrets round-trip by connection id
  insert into sigmere.connections (workspace_id, site_id, provider, status) values (w, s, 'google_ads', 'active') returning id into c;
  perform sigmere.store_connection_secret(c, 'refresh-1');
  perform sigmere.store_connection_secret(c, 'refresh-2');
  assert sigmere.read_connection_secret(c) = 'refresh-2', 'secret updated in place';
  assert (select token_ref from sigmere.connections where id = c) = 'sigmere_conn_' || c, 'token_ref names the secret';

  -- a Google click → lead, and a lead with only an email hash
  insert into sigmere.sources (site_id, channel, click_id_type, click_id) values (s, 'google_ads', 'gclid', 'GCLID-1') returning id into g;
  insert into sigmere.touches (site_id, visitor_id, session_id, source_id, ts) values (s, 'va', 'sa', g, now() - interval '2 hours') returning id into t;
  insert into sigmere.visitors (id, site_id, identity_hashes) values ('vb', s, '{"email_sha256":"abc"}');
  insert into sigmere.events (site_id, visitor_id, session_id, ts, type, consent_state) values (s, 'vb', 'sb', now() - interval '1 hour', 'form_submit', 'granted');
  insert into sigmere.leads (site_id, visitor_id, session_id, kind, ts, last_touch_id, status, outcome_source, outcome_at, value_cents)
    values (s, 'va', 'sa', 'call', now() - interval '1 hour', t, 'won', 'owner', now(), 45000) returning id into l1;
  insert into sigmere.leads (site_id, visitor_id, session_id, kind, ts) values (s, 'vb', 'sb', 'form', now() - interval '1 hour') returning id into l2;

  select * into r from sigmere.loop_candidates(s, now() - interval '1 day') where lead_id = l1;
  assert r.click_id = 'GCLID-1' and r.click_id_type = 'gclid', 'click id found through the visitor''s touches';
  assert r.won_at is not null and r.booked_at is not null, 'won implies booked';
  select * into r from sigmere.loop_candidates(s, now() - interval '1 day') where lead_id = l2;
  assert r.click_id is null and r.email_sha256 = 'abc' and r.consent = 'granted', 'hashes + consent';

  -- estimates need approval; the owner's own amount does not
  insert into sigmere.conversion_uploads (site_id, lead_id, platform, action, value_cents, value_state) values (s, l1, 'google_ads', 'won', 45000, 'owner');
  begin
    insert into sigmere.conversion_uploads (site_id, lead_id, platform, action, kind, value_cents, value_state) values (s, l1, 'google_ads', 'won', 'restate', 45000, 'local_estimate');
    raise exception 'estimate accepted without approval';
  exception when check_violation then null;
  end;
  update sigmere.conversion_uploads set status = 'sent', sent_at = now(), outcome_at = now() - interval '20 minutes', match_type = 'click_id' where lead_id = l1;

  -- synced spend replaces the typed monthly number for that platform
  insert into sigmere.manual_spend (site_id, month, platform, amount_cents) values (s, date_trunc('month', now())::date, 'google_ads', 99900);
  insert into sigmere.ad_spend_daily (site_id, date, platform, campaign_id, spend_cents) values (s, current_date, 'google_ads', '1', 1234);
  select cents into sp from sigmere.spend_in_range(s, now() - interval '1 day', now() + interval '1 second') where platform = 'google_ads';
  assert sp = 1234, format('synced spend wins: %s', sp);
end $$;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
do $$
declare s uuid := current_setting('test.site')::uuid; h jsonb;
begin
  h := sigmere.loop_health(s, 30);
  assert (h->>'leads')::int = 2 and (h->>'with_click')::int = 1 and (h->>'matchable')::int = 2, format('health counts %s', h);
  assert (h->>'sent')::int = 1 and (h->>'median_minutes')::int = 20, format('health timing %s', h);
  begin perform sigmere.read_connection_secret(gen_random_uuid()); raise exception 'members read secrets';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', true);
  h := sigmere.loop_health(s, 30);
  assert (h->>'leads')::int = 0 and (h->>'sent')::int = 0, 'RLS: other users see nothing';
end $$;
reset role;
\echo loop.sql OK
do $$
declare s uuid := current_setting('test.site')::uuid; r jsonb;
begin
  insert into sigmere.ad_spend_daily (site_id, date, platform, campaign_id, spend_cents, clicks, platform_conversions) values (s, current_date - 1, 'google_ads', '2', 5000, 10, 4)
    on conflict do nothing;
  insert into sigmere.search_terms_daily (site_id, date, campaign_id, adgroup_id, search_term, keyword, spend_cents, clicks, platform_conversions) values
    (s, current_date, '1', 'a', 'emergency plumber oakville', 'plumber', 900, 3, 1),
    (s, current_date, '1', 'a', 'plumber salary', 'plumber', 400, 2, 0);
  update sigmere.sources set keyword = 'plumber' where site_id = s and click_id = 'GCLID-1';
  r := sigmere.report_ads(s, now() - interval '7 days', now() + interval '1 second');
  assert (r->>'platform_conversions')::numeric = 4 and (r->>'leads')::int = 1 and (r->>'booked')::int = 1, format('truth gap %s', r);
  assert (r->'wasted_terms'->0->>'search_term') = 'plumber salary', 'wasted terms';
  assert (r->'keywords'->0->>'keyword') = 'plumber' and (r->'keywords'->0->>'leads')::int = 1, format('keywords %s', r->'keywords');
end $$;
\echo report_ads OK
