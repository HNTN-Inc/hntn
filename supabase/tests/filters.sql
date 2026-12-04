-- v2 filters: one builder for every report, picker values, saved views, hostnames, unverified domains.
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-0000000000c1'), ('00000000-0000-0000-0000-0000000000c2'), ('00000000-0000-0000-0000-0000000000c3');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select sigmere.create_workspace('Filter Physio') as ws \gset
insert into sigmere.sites (workspace_id, domain) values (:'ws', 'filters.ca') returning id as site \gset
reset role;
select set_config('test.site', :'site', false);
-- f2 is a teammate (member), f3 is a stranger
insert into sigmere.members (workspace_id, user_id, role) values (:'ws', '00000000-0000-0000-0000-0000000000c2', 'member');

do $$
declare
  s uuid := current_setting('test.site')::uuid;
  ga uuid; org uuid; t1 uuid; t2 uuid; t3 uuid;
begin
  insert into sigmere.sources (site_id, channel, platform, campaign_id, keyword) values (s, 'google_ads', null, 'c1', 'physio near me') returning id into ga;
  insert into sigmere.sources (site_id, channel) values (s, 'google_organic') returning id into org;
  insert into sigmere.sessions (id, site_id, visitor_id, started_at, landing_path, landing_host, source_id, pages, engaged_ms, device, fsa_approx) values
    ('a1', s, 'v1', now() - interval '2 days', '/physio', 'filters.ca', ga, 3, 40000, 'phone', 'V3A'),
    ('a2', s, 'v2', now() - interval '3 days', '/physio', 'lp.filters.ca', ga, 1, 2000, 'desktop', 'V3A'),
    ('o1', s, 'v1', now() - interval '5 days', '/', 'filters.ca', org, 2, 15000, 'phone', 'V2Y'),
    ('o2', s, 'v3', now() - interval '6 days', '/blog', 'filters.ca', org, 1, 1000, 'phone', null);
  insert into sigmere.touches (site_id, visitor_id, session_id, source_id, ts) values (s, 'v1', 'a1', ga, now() - interval '2 days') returning id into t1;
  insert into sigmere.touches (site_id, visitor_id, session_id, source_id, ts) values (s, 'v3', 'o2', org, now() - interval '6 days') returning id into t2;
  insert into sigmere.leads (site_id, visitor_id, session_id, kind, ts, last_touch_id, status, fsa) values
    (s, 'v1', 'a1', 'form', now() - interval '2 days', t1, 'booked', 'V3B'),
    (s, 'v3', 'o2', 'call', now() - interval '6 days', t2, 'new', null);
  -- a CRM lead with no visit
  insert into sigmere.leads (site_id, kind, ts) values (s, 'other', now() - interval '1 day');
  insert into sigmere.ad_spend_daily (site_id, date, platform, campaign_id, campaign_name, spend_cents) values
    (s, (now() - interval '2 days')::date, 'google_ads', 'c1', 'Search – Langley', 50000),
    (s, (now() - interval '2 days')::date, 'google_ads', 'c2', 'Brand', 10000);
end $$;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
do $$
declare
  s uuid := current_setting('test.site')::uuid;
  f timestamptz := now() - interval '30 days'; t timestamptz := now();
  o jsonb; v jsonb;
begin
  -- no filter = everything, including the lead with no visit
  o := sigmere.report_overview(s, f, t);
  assert (o->>'visits')::int = 4 and (o->>'leads')::int = 3, format('all: %s', o);
  assert (o->>'spend_cents')::bigint = 60000, 'all spend';
  -- the old 3-argument call still works
  assert (sigmere.report_overview(s, f, t, '{}')->>'visits')::int = 4;

  o := sigmere.report_overview(s, f, t, '{"q":"ads"}');
  assert (o->>'visits')::int = 2 and (o->>'leads')::int = 1, format('ads: %s', o);
  assert (o->>'spend_cents')::bigint = 60000, 'ads keep all ad spend';
  o := sigmere.report_overview(s, f, t, '{"q":"organic"}');
  assert (o->>'visits')::int = 2 and (o->>'leads')::int = 1 and o->>'spend_cents' is null, format('organic: %s', o);

  o := sigmere.report_overview(s, f, t, '{"plat":"google"}');
  assert (o->>'visits')::int = 4, 'organic Google search is platform google too';
  o := sigmere.report_overview(s, f, t, '{"camp":"c1"}');
  assert (o->>'visits')::int = 2 and (o->>'spend_cents')::bigint = 50000, format('campaign: %s', o);
  o := sigmere.report_overview(s, f, t, '{"kw":"physio near me"}');
  assert (o->>'visits')::int = 2, 'keyword';
  o := sigmere.report_overview(s, f, t, '{"dev":"phone"}');
  assert (o->>'visits')::int = 3 and (o->>'leads')::int = 2, format('phone: %s', o);
  o := sigmere.report_overview(s, f, t, '{"lp":"/physio"}');
  assert (o->>'visits')::int = 2 and (o->>'leads')::int = 1, 'landing page';
  o := sigmere.report_overview(s, f, t, '{"site":"lp.filters.ca"}');
  assert (o->>'visits')::int = 1 and (o->>'leads')::int = 0, 'website';
  -- area: visits by approximate area; a lead by its own postal code first
  o := sigmere.report_overview(s, f, t, '{"area":"v3a"}');
  assert (o->>'visits')::int = 2 and (o->>'leads')::int = 0, format('area visits: %s', o);
  assert (sigmere.report_overview(s, f, t, '{"area":"V3B"}')->>'leads')::int = 1, 'lead postal code wins';
  -- visitor: v1 came twice; a1 is the return
  o := sigmere.report_overview(s, f, t, '{"vis":"returning"}');
  assert (o->>'visits')::int = 1, format('returning: %s', o);
  assert (sigmere.report_overview(s, f, t, '{"vis":"new"}')->>'visits')::int = 3, 'new';
  -- combined filters are AND
  assert (sigmere.report_overview(s, f, t, '{"q":"ads","dev":"phone"}')->>'visits')::int = 1, 'and';

  -- sources and website take the same filters
  v := sigmere.report_sources(s, f, t, '{"dev":"desktop"}');
  assert jsonb_array_length(v->'channels') = 1 and v->'channels'->0->>'channel' = 'google_ads', format('sources: %s', v);
  v := sigmere.report_website(s, f, t, '{"q":"organic"}');
  assert (select sum((p->>'visits')::int) from jsonb_array_elements(v->'pages') p) = 2, 'website pages';

  -- picker values: counts under the other filters, campaign names from the ad platform
  v := sigmere.filter_values(s, f, t, '{"q":"ads","camp":"c9"}', 'camp');
  assert v->0->>'v' = 'c1' and v->0->>'label' = 'Search – Langley' and (v->0->>'n')::int = 2, format('camp values: %s', v);
  v := sigmere.filter_values(s, f, t, '{}', 'dev');
  assert v->0->>'v' = 'phone' and (v->0->>'n')::int = 3, format('dev values: %s', v);
  v := sigmere.filter_values(s, f, t, '{}', 'vis');
  assert (select (x->>'n')::int from jsonb_array_elements(v) x where x->>'v' = 'returning') = 1, format('vis values: %s', v);
  v := sigmere.filter_values(s, f, t, '{}', 'plat');
  assert (v->0->>'n')::int = 4, format('plat values: %s', v);
end $$;

-- saved views: mine, shared ones from teammates; strangers see nothing
insert into sigmere.saved_views (site_id, name, query) values (:'site', 'Google Ads on phones', 'q=ads&dev=phone');
insert into sigmere.saved_views (site_id, name, query, shared) values (:'site', 'Team view', 'range=90', true);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
do $$ begin
  assert (select count(*) from sigmere.saved_views) = 1, 'teammate sees only the shared view';
  begin
    update sigmere.saved_views set name = 'mine now';
    assert (select count(*) from sigmere.saved_views where name = 'mine now') = 0, 'cannot rename someone else''s view';
  end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c3';
do $$ begin
  assert (select count(*) from sigmere.saved_views) = 0, 'stranger sees none';
  assert (sigmere.report_overview(current_setting('test.site')::uuid, now() - interval '30 days', now())->>'visits')::int = 0, 'stranger sees zeros';
  begin
    insert into sigmere.saved_views (site_id, name, query) values (current_setting('test.site')::uuid, 'x', '');
    assert false, 'stranger saved a view';
  exception when insufficient_privilege then null;
  end;
end $$;

-- unverified domains: noted by the tag service only; approved by an editor
reset role;
select sigmere.note_unverified_domain(:'site', 'Staging.Netlify.app', '/');
select sigmere.note_unverified_domain(:'site', 'staging.netlify.app', '/pricing');
do $$ begin
  assert (select hits from sigmere.unverified_domains where hostname = 'staging.netlify.app') = 2, 'counted twice';
end $$;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c3';
do $$ begin
  begin
    perform sigmere.note_unverified_domain(current_setting('test.site')::uuid, 'evil.com', '/');
    assert false, 'users cannot note domains';
  exception when insufficient_privilege then null;
  end;
  begin
    perform sigmere.decide_unverified_domain(current_setting('test.site')::uuid, 'staging.netlify.app', true);
    assert false, 'stranger approved a domain';
  exception when insufficient_privilege then null;
  end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select sigmere.decide_unverified_domain(:'site', 'staging.netlify.app', true);
do $$ begin
  assert (select 'staging.netlify.app' = any (allowed_origins) from sigmere.sites where id = current_setting('test.site')::uuid), 'approved = allowed';
  assert (select status from sigmere.unverified_domains where hostname = 'staging.netlify.app') = 'approved';
  assert (sigmere.site_nav_stats(current_setting('test.site')::uuid)->>'hosts')::int = 2, 'two hosts seen';
end $$;
reset role;

-- ingest stores the hostname on every event and the landing host + area on the visit
select sigmere.ingest(jsonb_build_object(
  'site_id', :'site', 'visitor_id', 'vh', 'session_id', 'sh', 'device', 'phone', 'fsa_approx', 'V3A',
  'events', jsonb_build_array(
    jsonb_build_object('ts', now() - interval '1 minute', 'type', 'pageview', 'url', 'https://www.Book.filters.ca/start?x=1', 'path', '/start'),
    jsonb_build_object('ts', now(), 'type', 'pageview', 'url', 'https://filters.ca/thanks', 'path', '/thanks'))));
do $$ begin
  assert (select array_agg(hostname order by ts) from sigmere.events where session_id = 'sh') = array['book.filters.ca', 'filters.ca'], 'hostnames';
  assert (select landing_host = 'book.filters.ca' and fsa_approx = 'V3A' from sigmere.sessions where id = 'sh'), 'landing host + area';
  assert sigmere.host_of('not a url') is null and sigmere.host_of('http://localhost:3000/') = 'localhost';
end $$;
\echo 'filters: ok'
