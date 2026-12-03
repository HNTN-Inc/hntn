-- RLS isolation test. Run with scripts/test-db.sh (local Postgres with Supabase auth stubs).
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'), ('00000000-0000-0000-0000-00000000000c');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select sigmere.create_workspace('Alpha Physio') as ws_a \gset
insert into sigmere.sites (workspace_id, domain) values (:'ws_a', 'alpha.ca');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select sigmere.create_workspace('Beta Plumbing') as ws_b \gset
insert into sigmere.sites (workspace_id, domain) values (:'ws_b', 'beta.ca');
reset role;
insert into sigmere.events (site_id, visitor_id, session_id, ts, type) select id, 'v1', 's1', now(), 'pageview' from sigmere.sites where domain = 'alpha.ca';
insert into sigmere.leads (site_id, kind) select id, 'form' from sigmere.sites where domain = 'alpha.ca';
select set_config('test.ws_a', :'ws_a', false);
set role authenticated;
do $$
declare n int;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
  select count(*) into n from sigmere.sites; assert n = 1, 'B must see only its own site';
  select count(*) into n from sigmere.events; assert n = 0, 'B must not see A events';
  select count(*) into n from sigmere.leads; assert n = 0, 'B must not see A leads';
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
  select count(*) into n from sigmere.events; assert n = 1, 'A must see its events';
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
  select count(*) into n from sigmere.sites; assert n = 0, 'non-member sees nothing';
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
  begin
    insert into sigmere.sites (workspace_id, domain) values (current_setting('test.ws_a')::uuid, 'evil.ca');
    raise exception 'B inserted into A workspace';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
do $$
begin
  begin insert into sigmere.changes (site_id, actor, kind, summary) select id, 'user', 'x', E'two\nlines' from sigmere.sites limit 1; raise exception 'multi-line summary accepted';
  exception when check_violation then null; end;
  begin insert into sigmere.benchmarks values ('physio', 'city', 'oakville', 'cpl', 1, 2, 3, 4, 'sigmere_network', '2026-12-01'); raise exception 'network benchmark with n<5 accepted';
  exception when check_violation then null; end;
  begin insert into sigmere.conversion_uploads (site_id, lead_id, platform, action, value_state) select site_id, id, 'google_ads', 'Sigmere · Won', 'local_estimate' from sigmere.leads limit 1; raise exception 'unapproved estimate upload accepted';
  exception when check_violation then null; end;
  assert not exists (select 1 from pg_tables where schemaname = 'sigmere' and not rowsecurity), 'every table needs RLS';
end $$;
select 'RLS tests passed' as result;
