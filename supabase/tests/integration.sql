-- Integration foundation: agency links, client creation, white-label, token auth + rate limit, Connect codes,
-- webhook fan-out (own workspace, agency, Connect app) and what a stranger can't see or do.
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-0000000000b1'), ('00000000-0000-0000-0000-0000000000b2'), ('00000000-0000-0000-0000-0000000000b3');
set role authenticated;
-- b1 runs the agency and owns a business; b2 owns another business; b3 is a stranger.
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select sigmere.create_workspace('Hinton Ad', 'agency') as agency \gset
select sigmere.create_workspace('Own Biz') as own \gset
insert into sigmere.sites (workspace_id, domain) values (:'own', 'ownbiz.ca') returning id as own_site \gset
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select sigmere.create_workspace('Other Biz') as other \gset
insert into sigmere.sites (workspace_id, domain) values (:'other', 'otherbiz.ca') returning id as other_site \gset
reset role;
select set_config('t.agency', :'agency', false), set_config('t.own', :'own', false), set_config('t.other', :'other', false),
       set_config('t.own_site', :'own_site', false), set_config('t.other_site', :'other_site', false);

-- Raw updates can't move a workspace under an agency or change its kind; only the name.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
do $$ begin
  begin
    update sigmere.workspaces set parent_workspace_id = current_setting('t.agency')::uuid where id = current_setting('t.other')::uuid;
    raise exception 'raw parent update allowed';
  exception when insufficient_privilege then null; end;
  update sigmere.workspaces set name = 'Other Biz Inc' where id = current_setting('t.other')::uuid;
  assert (select name from sigmere.workspaces where id = current_setting('t.other')::uuid) = 'Other Biz Inc', 'name edit';
  -- b2 isn't an agency admin: can't attach their business to Hinton Ad
  begin perform sigmere.attach_to_agency(current_setting('t.other')::uuid, current_setting('t.agency')::uuid); raise exception 'attach without agency role';
  exception when raise_exception then if sqlerrm like 'attach without%' then raise; end if; end;
end $$;

-- b1 attaches their own business; creates a client; b1 sees both through the agency.
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ declare s uuid; begin
  -- can't attach someone else's business
  begin perform sigmere.attach_to_agency(current_setting('t.other')::uuid, current_setting('t.agency')::uuid); raise exception 'attached a business b1 does not own';
  exception when raise_exception then if sqlerrm like 'attached%' then raise; end if; end;
  -- an agency can't be a client
  begin perform sigmere.attach_to_agency(current_setting('t.agency')::uuid, current_setting('t.agency')::uuid); raise exception 'self attach';
  exception when raise_exception then if sqlerrm like 'self%' then raise; end if; end;
  perform sigmere.attach_to_agency(current_setting('t.own')::uuid, current_setting('t.agency')::uuid);
  s := sigmere.create_client(current_setting('t.agency')::uuid, 'Neuro Clinic', 'neuro.ca');
  assert (select count(*) from sigmere.sites where id = s) = 1, 'agency member sees the new client site';
  assert (select parent_workspace_id from sigmere.workspaces w join sigmere.sites x on x.workspace_id = w.id where x.id = s) = current_setting('t.agency')::uuid, 'client under agency';
  perform set_config('t.client_site', s::text, false);
  -- bad domain refused
  begin perform sigmere.create_client(current_setting('t.agency')::uuid, 'X', 'not a domain'); raise exception 'bad domain allowed';
  exception when raise_exception then if sqlerrm like 'bad domain allowed' then raise; end if; end;
  -- white-label: set by the agency; tag_domain_verified can't be self-set
  perform sigmere.set_white_label(current_setting('t.agency')::uuid, '{"enabled":false,"name":"Hinton Tag","tag_domain":"tag.hintonad.com","tag_domain_verified":true}');
  assert (select white_label->>'name' from sigmere.workspaces where id = current_setting('t.agency')::uuid) = 'Hinton Tag', 'white label saved';
  assert not (select (white_label->>'tag_domain_verified')::bool from sigmere.workspaces where id = current_setting('t.agency')::uuid), 'verified cannot be self-set';
  -- a client created by the agency has no owner of its own: the agency can't let it go yet
  begin perform sigmere.detach_from_agency((select workspace_id from sigmere.sites where id = s)); raise exception 'orphaned a client';
  exception when raise_exception then if sqlerrm like 'orphaned%' then raise; end if; end;
end $$;

-- The stranger sees none of it, and can't set white-label or create clients.
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b3';
do $$ begin
  assert (select count(*) from sigmere.sites where id in (current_setting('t.own_site')::uuid, current_setting('t.client_site')::uuid)) = 0, 'stranger sees no sites';
  begin perform sigmere.set_white_label(current_setting('t.agency')::uuid, '{}'); raise exception 'stranger set white label';
  exception when raise_exception then if sqlerrm like 'stranger%' then raise; end if; end;
  begin perform sigmere.create_client(current_setting('t.agency')::uuid, 'X', 'x.ca'); raise exception 'stranger created client';
  exception when raise_exception then if sqlerrm like 'stranger%' then raise; end if; end;
end $$;
reset role;

-- Tokens, Connect, webhooks (service role paths) --------------------------------------------------------
do $$
declare ag uuid := current_setting('t.agency')::uuid; own uuid := current_setting('t.own')::uuid; oth uuid := current_setting('t.other')::uuid;
  own_site uuid := current_setting('t.own_site')::uuid; oth_site uuid := current_setting('t.other_site')::uuid;
  r record; n int; i uuid; e_ag uuid; e_app uuid; e_other uuid; l uuid;
begin
  insert into sigmere.api_tokens (workspace_id, kind, name, prefix, token_sha256, scopes) values (ag, 'key', 'Hinton HQ', 'sgk_abc', 'H_AGENCY', '{read,write:outcomes}');
  select * into r from sigmere.api_auth('H_AGENCY', 3);
  assert r.workspace_id = ag and r.allowed and r.kind = 'key', 'agency key works';
  perform sigmere.api_auth('H_AGENCY', 3); perform sigmere.api_auth('H_AGENCY', 3);
  select * into r from sigmere.api_auth('H_AGENCY', 3);
  assert not r.allowed, 'rate limited after 3 in a minute';
  select * into r from sigmere.api_auth('NOPE');
  assert r.token_id is null, 'unknown token';
  -- reach: agency + its clients, not other businesses
  assert own = any (array(select sigmere.api_workspaces(ag))), 'agency reaches its client';
  assert not (oth = any (array(select sigmere.api_workspaces(ag)))), 'agency does not reach others';
  assert (select count(*) from sigmere.api_workspaces(own)) = 1, 'business key reaches itself only';
  update sigmere.api_tokens set revoked_at = now() where token_sha256 = 'H_AGENCY';
  select * into r from sigmere.api_auth('H_AGENCY');
  assert r.token_id is null, 'revoked key refused';

  -- Connect: b2 approves Hinton Ad's app for Other Biz; the code is single-use, bound to app + redirect
  insert into sigmere.integrations (workspace_id, name, client_id, client_secret_sha256, redirect_uris) values (ag, 'Hinton Ad', 'sgi_x', 'SECRET_H', '{https://app.hintonad.com/cb}') returning id into i;
  insert into sigmere.connect_codes (code_sha256, integration_id, workspace_id, scopes, redirect_uri, expires_at) values ('CODE_H', i, oth, '{read}', 'https://app.hintonad.com/cb', now() + interval '10 minutes');
  begin perform sigmere.redeem_connect_code('CODE_H', 'sgi_x', 'WRONG', 'https://app.hintonad.com/cb', 'T1', 'sgc_1'); raise exception 'wrong secret accepted';
  exception when raise_exception then if sqlerrm <> 'invalid_client' then raise; end if; end;
  begin perform sigmere.redeem_connect_code('CODE_H', 'sgi_x', 'SECRET_H', 'https://evil.example/cb', 'T1', 'sgc_1'); raise exception 'wrong redirect accepted';
  exception when raise_exception then if sqlerrm <> 'invalid_grant' then raise; end if; end;
  select * into r from sigmere.redeem_connect_code('CODE_H', 'sgi_x', 'SECRET_H', 'https://app.hintonad.com/cb', 'T_CONNECT', 'sgc_1');
  assert r.workspace_id = oth and r.scopes = '{read}', 'code redeemed';
  begin perform sigmere.redeem_connect_code('CODE_H', 'sgi_x', 'SECRET_H', 'https://app.hintonad.com/cb', 'T2', 'sgc_2'); raise exception 'code reused';
  exception when raise_exception then if sqlerrm <> 'invalid_grant' then raise; end if; end;
  select * into r from sigmere.api_auth('T_CONNECT');
  assert r.workspace_id = oth and r.kind = 'connect' and r.integration_id = i, 'connect token works';
  -- PKCE: a code with a challenge needs the matching verifier
  insert into sigmere.connect_codes (code_sha256, integration_id, workspace_id, scopes, redirect_uri, code_challenge, expires_at) values ('CODE_P', i, oth, '{read}', 'https://app.hintonad.com/cb', 'CH', now() + interval '10 minutes');
  begin perform sigmere.redeem_connect_code('CODE_P', 'sgi_x', 'SECRET_H', 'https://app.hintonad.com/cb', 'T3', 'sgc_3', 'NOT_CH'); raise exception 'pkce skipped';
  exception when raise_exception then if sqlerrm <> 'invalid_grant' then raise; end if; end;

  -- Webhooks: agency endpoint hears its client; app endpoint hears the business that approved the app;
  -- the other business's own endpoint hears only itself.
  insert into sigmere.webhook_endpoints (workspace_id, url, events) values (ag, 'https://hq.example/wh', '{lead.created,tag.silent}') returning id into e_ag;
  insert into sigmere.webhook_endpoints (workspace_id, integration_id, url, events) values (ag, i, 'https://hq.example/app', '{lead.created,lead.outcome,accuracy.changed}') returning id into e_app;
  insert into sigmere.webhook_endpoints (workspace_id, url, events) values (oth, 'https://other.example/wh', '{lead.created}') returning id into e_other;
  begin insert into sigmere.webhook_endpoints (workspace_id, url, events) values (oth, 'http://insecure.example', '{lead.created}'); raise exception 'http allowed';
  exception when check_violation then null; end;

  insert into sigmere.leads (site_id, visitor_id, kind) values (own_site, 'v_own', 'form');
  insert into sigmere.leads (site_id, visitor_id, kind) values (oth_site, 'v_oth', 'form') returning id into l;
  insert into sigmere.leads (site_id, visitor_id, kind, is_spam) values (oth_site, 'v_spam', 'form', true);
  assert (select count(*) from sigmere.webhook_deliveries where endpoint_id = e_ag and event = 'lead.created') = 1, 'agency hears client lead only';
  assert (select payload->'data'->>'domain' from sigmere.webhook_deliveries where endpoint_id = e_ag) = 'ownbiz.ca', 'agency payload is its client';
  assert (select count(*) from sigmere.webhook_deliveries where endpoint_id = e_app and event = 'lead.created') = 1, 'app hears the business that approved it (not spam)';
  assert (select count(*) from sigmere.webhook_deliveries where endpoint_id = e_other) = 1, 'business hears itself, not spam';
  assert (select payload->'data' ? 'fields_safe' from sigmere.webhook_deliveries where endpoint_id = e_other) is false, 'no contact fields in payload';

  insert into sigmere.outcomes (lead_id, site_id, stage, source, via) values (l, oth_site, 'booked', 'crm', 'api:sgc_1');
  assert (select payload->'data'->>'stage' from sigmere.webhook_deliveries where endpoint_id = e_app and event = 'lead.outcome') = 'booked', 'outcome event';
  update sigmere.sites set accuracy_state = 'accurate' where id = oth_site;
  update sigmere.sites set accuracy_state = 'accurate' where id = oth_site; -- no change, no event
  assert (select count(*) from sigmere.webhook_deliveries where endpoint_id = e_app and event = 'accuracy.changed') = 1, 'accuracy event once';
  update sigmere.sites set status = 'silent' where id = own_site;
  assert (select count(*) from sigmere.webhook_deliveries where endpoint_id = e_ag and event = 'tag.silent') = 1, 'tag.silent to agency';

  -- disconnecting the app stops its events
  update sigmere.api_tokens set revoked_at = now() where token_sha256 = 'T_CONNECT';
  select count(*) into n from sigmere.webhook_deliveries where endpoint_id = e_app;
  insert into sigmere.leads (site_id, visitor_id, kind) values (oth_site, 'v_oth2', 'call');
  assert (select count(*) from sigmere.webhook_deliveries where endpoint_id = e_app) = n, 'revoked app hears nothing';
  perform set_config('t.e_ag', e_ag::text, false);
end $$;

-- Admins see key metadata but never hashes; strangers see nothing.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ begin
  assert (select count(*) from sigmere.api_tokens where workspace_id = current_setting('t.agency')::uuid) = 1, 'admin sees own key';
  begin perform token_sha256 from sigmere.api_tokens limit 1; raise exception 'hash readable';
  exception when insufficient_privilege then null; end;
  begin perform client_secret_sha256 from sigmere.integrations limit 1; raise exception 'secret hash readable';
  exception when insufficient_privilege then null; end;
  assert (select count(*) from sigmere.webhook_deliveries d join sigmere.webhook_endpoints e on e.id = d.endpoint_id where e.workspace_id = current_setting('t.agency')::uuid) > 0, 'admin sees deliveries';
  begin perform * from sigmere.connect_codes; raise exception 'codes readable';
  exception when insufficient_privilege then null; end;
  begin insert into sigmere.api_tokens (workspace_id, kind, name, prefix, token_sha256, scopes) values (current_setting('t.agency')::uuid, 'key', 'x', 'x', 'x', '{read}'); raise exception 'direct key insert';
  exception when insufficient_privilege then null; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b3';
do $$ begin
  assert (select count(*) from sigmere.api_tokens) = 0 and (select count(*) from sigmere.webhook_endpoints) = 0
     and (select count(*) from sigmere.webhook_deliveries) = 0 and (select count(*) from sigmere.integrations) = 0, 'stranger sees no integration rows';
  begin perform sigmere.api_auth('T_CONNECT'); raise exception 'api_auth callable by users';
  exception when insufficient_privilege then null; end;
  begin perform sigmere.emit_event(current_setting('t.own_site')::uuid, 'lead.created', '{}'); raise exception 'emit callable by users';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'integration ok';

-- Paging, claiming, agency lookup
do $$ declare j jsonb; n int; c int; begin
  select count(*) into n from sigmere.api_leads(current_setting('t.other_site')::uuid, null, null, null, null, 50);
  assert n = 2, 'non-test non-spam leads listed: ' || n;
  select count(*) into n from sigmere.api_leads(current_setting('t.other_site')::uuid, null, null, null, null, 50, false, true);
  assert n = 3, 'spam when asked';
  select count(*) into c from sigmere.claim_webhook_deliveries(1000);
  assert c > 0, 'claimed';
  assert (select count(*) from sigmere.claim_webhook_deliveries(1000)) = 0, 'claimed rows not handed out twice';
end $$;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ begin
  assert sigmere.workspace_agency(current_setting('t.own')::uuid)->>'name' = 'Hinton Ad', 'client sees its agency';
  assert sigmere.workspace_agency(current_setting('t.own')::uuid)->'white_label' = 'null'::jsonb, 'white-label hidden while off';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b3';
do $$ begin
  assert sigmere.workspace_agency(current_setting('t.own')::uuid) is null, 'stranger gets nothing';
end $$;
reset role;
select 'integration paging ok';

-- A broken webhook queue never blocks a lead: the lead is saved and the problem logged.
do $$ declare n int; begin
  alter table sigmere.webhook_deliveries add constraint test_break check (false) not valid;
  insert into sigmere.leads (site_id, visitor_id, kind) values (current_setting('t.own_site')::uuid, 'v_safe', 'form');
  assert exists (select 1 from sigmere.leads where visitor_id = 'v_safe'), 'lead saved despite webhook failure';
  assert exists (select 1 from sigmere.error_log where route = 'trigger leads_webhook'), 'failure logged';
  alter table sigmere.webhook_deliveries drop constraint test_break;
end $$;
select 'integration safety ok';
set role authenticated;
do $$ begin
  begin perform sigmere.on_site_change(); raise exception 'trigger fn callable';
  exception when insufficient_privilege then null; when feature_not_supported then null; end;
end $$;
reset role;
