-- Accuracy core: RLS on ground truth, reconciliation inputs, miss context, the gate, missed-lead status.
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select sigmere.create_workspace('Accurate Co') as ws \gset
insert into sigmere.sites (workspace_id, domain) values (:'ws', 'accurate.ca') returning id as site \gset
reset role;
select set_config('test.site', :'site', false);

do $$
declare s uuid := current_setting('test.site')::uuid; g uuid; t uuid; l uuid; tr uuid; m uuid; j jsonb; r record;
begin
  insert into sigmere.sources (site_id, channel) values (s, 'google_organic') returning id into g;
  insert into sigmere.touches (site_id, visitor_id, session_id, source_id, ts) values (s, 'v1', 's1', g, now() - interval '1 hour') returning id into t;
  insert into sigmere.visitors (id, site_id, identity_hashes) values ('v1', s, '{"email_sha256":"E1"}');
  insert into sigmere.events (site_id, visitor_id, session_id, ts, type, consent_state) values
    (s, 'v1', 's1', now() - interval '1 hour', 'pageview', 'granted'),
    (s, 'v2', 's2', now() - interval '50 minutes', 'pageview', 'denied'),
    (s, 'v2', 's2', now() - interval '45 minutes', 'form_start', 'denied');
  insert into sigmere.leads (site_id, visitor_id, session_id, kind, ts, last_touch_id) values (s, 'v1', 's1', 'form', now() - interval '55 minutes', t) returning id into l;

  select * into r from sigmere.accuracy_leads(s, now() - interval '1 day');
  assert r.id = l and r.email_sha256 = 'E1' and r.channel = 'google_organic', 'lead with hashes and source';
  j := sigmere.accuracy_sessions(s, now() - interval '1 day');
  assert (j->>'sessions')::int = 2 and (j->>'unmeasurable')::int = 1, 'refused-tracking sessions counted: ' || j;
  j := sigmere.miss_context(s, 'v2', now() - interval '40 minutes');
  assert (j->>'tag_live_at')::bool and not (j->>'visitor_seen')::bool and (j->>'form_events')::bool and (j->>'consent_denied')::bool, 'miss context: ' || j;

  -- the gate: closed while checking, open when accurate, 48 h grace when degraded
  assert not sigmere.accuracy_gate(s), 'checking = closed';
  update sigmere.sites set accuracy_state = 'accurate' where id = s;
  assert sigmere.accuracy_gate(s), 'accurate = open';
  update sigmere.sites set accuracy_state = 'degraded', accuracy_degraded_since = now() - interval '10 hours' where id = s;
  assert sigmere.accuracy_gate(s), 'degraded under 48 h = open';
  update sigmere.sites set accuracy_degraded_since = now() - interval '3 days' where id = s;
  assert not sigmere.accuracy_gate(s), 'degraded over 48 h = closed';

  insert into sigmere.truth_leads (site_id, source, external_id, ts, kind, sg_vid) values (s, 'inbox', 'em_1', now() - interval '40 minutes', 'form', 'v2') returning id into tr;
  insert into sigmere.missed_leads (site_id, truth_lead_id, ts, cause) values (s, tr, now() - interval '40 minutes', 'visitor_not_seen') returning id into m;
  perform set_config('test.missed', m::text, false);
  begin
    insert into sigmere.truth_leads (site_id, source, external_id, ts) values (s, 'inbox', 'em_1', now());
    raise exception 'duplicate truth row allowed';
  exception when unique_violation then null;
  end;
end $$;

-- A member reads and updates status; a stranger sees nothing and can't change it.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$ begin
  assert (select count(*) from sigmere.truth_leads) = 1 and (select count(*) from sigmere.missed_leads) = 1, 'member reads ground truth';
  perform sigmere.set_missed_status(current_setting('test.missed')::uuid, 'explained', 'Came in by phone');
  assert (select status from sigmere.missed_leads) = 'explained', 'status set';
  begin
    update sigmere.missed_leads set cause = 'x';
    assert (select cause from sigmere.missed_leads) <> 'x', 'no direct writes';
  exception when insufficient_privilege then null;
  end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
do $$ begin
  assert (select count(*) from sigmere.truth_leads) = 0 and (select count(*) from sigmere.missed_leads) = 0, 'stranger sees nothing';
  begin
    perform sigmere.set_missed_status(current_setting('test.missed')::uuid, 'fixed');
    raise exception 'stranger changed status';
  exception when raise_exception then
    if sqlerrm <> 'not allowed' then raise; end if;
  end;
  begin
    perform sigmere.accuracy_gate(gen_random_uuid());
    raise exception 'accuracy_gate callable by users';
  exception when insufficient_privilege then null;
  end;
  begin
    perform sigmere.accuracy_leads(gen_random_uuid(), now());
    raise exception 'accuracy_leads callable by users';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
select 'accuracy ok';
