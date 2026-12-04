-- Phase 6: the integration foundation (docs/DIRECTION.md §2). Agencies and their clients, API keys, the public
-- API's access checks, the "Connect Sigmere" flow, webhooks and white-label. Hinton Ad uses exactly this, like
-- any other agency: no private shortcuts into the engine.
-- Secrets: API tokens and Connect app secrets are stored only as SHA-256 hashes; webhook signing secrets live
-- in Vault (they must be readable to sign), named by endpoint id.

-- ---------------------------------------------------------------------------
-- Workspaces: only the name is edited directly. Agency links, kind and white-label go through functions below,
-- so an admin can't hand their workspace to an agency (or turn it into one) by a raw update.
-- ---------------------------------------------------------------------------
revoke update on sigmere.workspaces from authenticated;
grant update (name) on sigmere.workspaces to authenticated;

create or replace function sigmere.is_direct_role(p_ws uuid, p_roles sigmere.member_role[])
returns boolean language sql stable security definer set search_path = sigmere, pg_temp as $$
  select exists (select 1 from sigmere.members where workspace_id = p_ws and user_id = auth.uid() and role = any (p_roles));
$$;
revoke all on function sigmere.is_direct_role(uuid, sigmere.member_role[]) from public, anon;
grant execute on function sigmere.is_direct_role(uuid, sigmere.member_role[]) to authenticated, service_role;

-- Bring a business you own under an agency you run. Both sides must agree, so the caller must be the
-- business's owner and an owner/admin of the agency. One level only: agencies can't be clients.
create or replace function sigmere.attach_to_agency(p_ws uuid, p_agency uuid)
returns void language plpgsql security definer set search_path = sigmere, pg_temp as $$
begin
  if not sigmere.is_direct_role(p_ws, array['owner']::sigmere.member_role[]) then raise exception 'only the business owner can do this'; end if;
  if not sigmere.is_direct_role(p_agency, array['owner', 'admin']::sigmere.member_role[]) then raise exception 'not an agency admin'; end if;
  if p_ws = p_agency then raise exception 'not allowed'; end if;
  if (select kind from sigmere.workspaces where id = p_agency) <> 'agency' then raise exception 'not an agency'; end if;
  if (select kind from sigmere.workspaces where id = p_ws) <> 'business' then raise exception 'only a business can be a client'; end if;
  update sigmere.workspaces set parent_workspace_id = p_agency where id = p_ws;
end $$;

-- Leave an agency: the business owner can always do this; an agency admin can let a client go only if the
-- client has its own owner (so the data never ends up with nobody).
create or replace function sigmere.detach_from_agency(p_ws uuid)
returns void language plpgsql security definer set search_path = sigmere, pg_temp as $$
declare parent uuid;
begin
  select parent_workspace_id into parent from sigmere.workspaces where id = p_ws;
  if parent is null then return; end if;
  if sigmere.is_direct_role(p_ws, array['owner']::sigmere.member_role[]) then null;
  elsif sigmere.is_direct_role(parent, array['owner', 'admin']::sigmere.member_role[]) then
    if not exists (select 1 from sigmere.members where workspace_id = p_ws and role = 'owner') then
      raise exception 'this client has no owner of its own yet; invite one before letting it go';
    end if;
  else raise exception 'not allowed';
  end if;
  update sigmere.workspaces set parent_workspace_id = null where id = p_ws;
end $$;

-- A new client of an agency: workspace + site. The agency's people reach it through the agency.
create or replace function sigmere.create_client(p_agency uuid, p_name text, p_domain text)
returns uuid language plpgsql security definer set search_path = sigmere, pg_temp as $$
begin
  if not sigmere.is_direct_role(p_agency, array['owner', 'admin', 'member']::sigmere.member_role[]) then raise exception 'not allowed'; end if;
  return sigmere.create_client_as_service(p_agency, p_name, p_domain, auth.uid());
end $$;

-- Same, for the API (an agency key with write:clients). Service role only.
create or replace function sigmere.create_client_as_service(p_agency uuid, p_name text, p_domain text, p_by uuid default null)
returns uuid language plpgsql security definer set search_path = sigmere, pg_temp as $$
declare ws uuid; s uuid;
begin
  if (select kind from sigmere.workspaces where id = p_agency) is distinct from 'agency' then raise exception 'not an agency'; end if;
  if p_domain !~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' then raise exception 'bad domain'; end if;
  if length(coalesce(trim(p_name), '')) = 0 or length(p_name) > 120 then raise exception 'bad name'; end if;
  insert into sigmere.workspaces (name, kind, parent_workspace_id, created_by) values (trim(p_name), 'business', p_agency, p_by) returning id into ws;
  insert into sigmere.sites (workspace_id, domain, allowed_origins) values (ws, p_domain, array[p_domain, 'www.' || p_domain]) returning id into s;
  return s;
end $$;

-- White-label lives on the agency (spec 8.5): product names, logo, colours, tag domain. Validated in the app;
-- tag_domain_verified is never set from here (the tag.hintonad.com switch-over is a separate approved step).
create or replace function sigmere.set_white_label(p_agency uuid, p_config jsonb)
returns void language plpgsql security definer set search_path = sigmere, pg_temp as $$
begin
  if not sigmere.is_direct_role(p_agency, array['owner', 'admin']::sigmere.member_role[]) then raise exception 'not allowed'; end if;
  if (select kind from sigmere.workspaces where id = p_agency) <> 'agency' then raise exception 'not an agency'; end if;
  if jsonb_typeof(p_config) <> 'object' or length(p_config::text) > 4000 then raise exception 'bad config'; end if;
  update sigmere.workspaces
     set white_label = (p_config - 'tag_domain_verified') || jsonb_build_object('tag_domain_verified',
           coalesce((white_label->>'tag_domain_verified')::boolean, false) and white_label->>'tag_domain' is not distinct from p_config->>'tag_domain')
   where id = p_agency;
end $$;

revoke all on function sigmere.attach_to_agency(uuid, uuid), sigmere.detach_from_agency(uuid), sigmere.create_client(uuid, text, text),
  sigmere.set_white_label(uuid, jsonb) from public, anon;
grant execute on function sigmere.attach_to_agency(uuid, uuid), sigmere.detach_from_agency(uuid), sigmere.create_client(uuid, text, text),
  sigmere.set_white_label(uuid, jsonb) to authenticated;
revoke all on function sigmere.create_client_as_service(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function sigmere.create_client_as_service(uuid, text, text, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Connect apps ("Connect Sigmere"): an app registered by a workspace (usually an agency) that businesses
-- approve. Authorization-code flow; the client secret is kept only as a hash.
-- ---------------------------------------------------------------------------
create table if not exists sigmere.integrations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references sigmere.workspaces(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  client_id text not null unique,
  client_secret_sha256 text not null,
  redirect_uris text[] not null check (cardinality(redirect_uris) between 1 and 5),
  scopes text[] not null default '{read,write:outcomes}',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index if not exists integrations_ws on sigmere.integrations (workspace_id);

-- ---------------------------------------------------------------------------
-- API tokens: API keys (made by a workspace admin) and Connect tokens (issued to an app a business approved).
-- An agency key reaches the agency's clients too. Only the hash is stored; the token is shown once.
-- ---------------------------------------------------------------------------
create table if not exists sigmere.api_tokens (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references sigmere.workspaces(id) on delete cascade,
  kind text not null check (kind in ('key', 'connect')),
  name text not null check (length(name) between 1 and 80),
  prefix text not null,
  token_sha256 text not null unique,
  scopes text[] not null,
  integration_id uuid references sigmere.integrations(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  rate_window timestamptz,
  rate_count int not null default 0,
  check ((kind = 'connect') = (integration_id is not null))
);
create index if not exists api_tokens_ws on sigmere.api_tokens (workspace_id);

create table if not exists sigmere.connect_codes (
  code_sha256 text primary key,
  integration_id uuid not null references sigmere.integrations(id) on delete cascade,
  workspace_id uuid not null references sigmere.workspaces(id) on delete cascade,
  scopes text[] not null,
  redirect_uri text not null,
  code_challenge text,
  user_id uuid references auth.users(id) on delete set null,
  expires_at timestamptz not null,
  used_at timestamptz
);

-- One call per API request: find the token, count it against the per-minute limit, note when it was used.
create or replace function sigmere.api_auth(p_hash text, p_limit int default 600)
returns table (token_id uuid, workspace_id uuid, kind text, scopes text[], integration_id uuid, prefix text, allowed boolean)
language plpgsql security definer set search_path = sigmere, pg_temp as $$
declare m timestamptz := date_trunc('minute', now());
begin
  return query
  update sigmere.api_tokens t
     set rate_count = case when t.rate_window is distinct from m then 1 else t.rate_count + 1 end,
         rate_window = m,
         last_used_at = now()
   where t.token_sha256 = p_hash and t.revoked_at is null
     and (t.integration_id is null or exists (select 1 from sigmere.integrations i where i.id = t.integration_id and i.revoked_at is null))
  returning t.id, t.workspace_id, t.kind, t.scopes, t.integration_id, t.prefix, t.rate_count <= p_limit;
end $$;

-- Workspaces a token's workspace reaches: itself and, for an agency, its clients.
create or replace function sigmere.api_workspaces(p_ws uuid)
returns setof uuid language sql stable security definer set search_path = sigmere, pg_temp as $$
  select p_ws union select id from sigmere.workspaces where parent_workspace_id = p_ws
    and (select kind from sigmere.workspaces where id = p_ws) = 'agency';
$$;

-- Redeem a Connect code once, within 10 minutes, for the app that asked for it. Returns the new token's id.
create or replace function sigmere.redeem_connect_code(p_code_hash text, p_client_id text, p_secret_hash text, p_redirect text,
  p_token_hash text, p_prefix text, p_verifier_hash text default null)
returns table (token_id uuid, workspace_id uuid, scopes text[])
language plpgsql security definer set search_path = sigmere, pg_temp as $$
declare c sigmere.connect_codes; i sigmere.integrations; t uuid;
begin
  select * into i from sigmere.integrations where client_id = p_client_id and revoked_at is null;
  if i.id is null or i.client_secret_sha256 <> p_secret_hash then raise exception 'invalid_client'; end if;
  update sigmere.connect_codes set used_at = now()
   where code_sha256 = p_code_hash and used_at is null and expires_at > now() and integration_id = i.id and redirect_uri = p_redirect
  returning * into c;
  if c.code_sha256 is null then raise exception 'invalid_grant'; end if;
  if c.code_challenge is not null and c.code_challenge is distinct from p_verifier_hash then raise exception 'invalid_grant'; end if;
  insert into sigmere.api_tokens (workspace_id, kind, name, prefix, token_sha256, scopes, integration_id, created_by)
  values (c.workspace_id, 'connect', i.name, p_prefix, p_token_hash, c.scopes, i.id, c.user_id) returning id into t;
  return query select t, c.workspace_id, c.scopes;
end $$;

revoke all on function sigmere.api_auth(text, int), sigmere.api_workspaces(uuid),
  sigmere.redeem_connect_code(text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function sigmere.api_auth(text, int), sigmere.api_workspaces(uuid),
  sigmere.redeem_connect_code(text, text, text, text, text, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- Webhooks: lead.created, lead.outcome, accuracy.changed, tag.silent. Standard Webhooks signing (same scheme
-- Resend/Svix use), retried with backoff by /api/jobs/webhooks.
-- An endpoint gets events from its own workspace, its clients (agency), or, if tied to a Connect app, from
-- every workspace that approved that app.
-- ---------------------------------------------------------------------------
create table if not exists sigmere.webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references sigmere.workspaces(id) on delete cascade,
  integration_id uuid references sigmere.integrations(id) on delete cascade,
  url text not null check (url ~ '^https://' and length(url) <= 500),
  events text[] not null check (events <@ array['lead.created', 'lead.outcome', 'accuracy.changed', 'tag.silent'] and cardinality(events) > 0),
  description text check (length(description) <= 120),
  enabled boolean not null default true,
  failing_since timestamptz,
  disabled_reason text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists webhook_endpoints_ws on sigmere.webhook_endpoints (workspace_id);

create table if not exists sigmere.webhook_deliveries (
  id uuid primary key default gen_random_uuid(), -- sent as webhook-id, so receivers can drop repeats
  endpoint_id uuid not null references sigmere.webhook_endpoints(id) on delete cascade,
  event text not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_code int,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists webhook_deliveries_due on sigmere.webhook_deliveries (next_attempt_at) where status = 'pending';
create index if not exists webhook_deliveries_endpoint on sigmere.webhook_deliveries (endpoint_id, created_at desc);

create or replace function sigmere.store_webhook_secret(p_endpoint uuid, p_secret text)
returns void language plpgsql security definer set search_path = sigmere, vault, pg_temp as $$
declare n text := 'sigmere_whk_' || p_endpoint; existing uuid;
begin
  select id into existing from vault.secrets where name = n;
  if existing is null then perform vault.create_secret(p_secret, n, 'Sigmere webhook signing secret');
  else perform vault.update_secret(existing, p_secret); end if;
end $$;
create or replace function sigmere.read_webhook_secret(p_endpoint uuid)
returns text language sql stable security definer set search_path = sigmere, vault, pg_temp as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'sigmere_whk_' || p_endpoint;
$$;
create or replace function sigmere.drop_webhook_secret(p_endpoint uuid)
returns void language sql security definer set search_path = sigmere, vault, pg_temp as $$
  delete from vault.secrets where name = 'sigmere_whk_' || p_endpoint;
$$;
revoke all on function sigmere.store_webhook_secret(uuid, text), sigmere.read_webhook_secret(uuid), sigmere.drop_webhook_secret(uuid)
  from public, anon, authenticated;
grant execute on function sigmere.store_webhook_secret(uuid, text), sigmere.read_webhook_secret(uuid), sigmere.drop_webhook_secret(uuid) to service_role;

-- Queue one event for every endpoint that should hear about this site.
create or replace function sigmere.emit_event(p_site uuid, p_event text, p_data jsonb)
returns void language plpgsql security definer set search_path = sigmere, pg_temp as $$
declare ws uuid; parent uuid;
begin
  select s.workspace_id, w.parent_workspace_id into ws, parent from sigmere.sites s join sigmere.workspaces w on w.id = s.workspace_id where s.id = p_site;
  if ws is null then return; end if;
  insert into sigmere.webhook_deliveries (endpoint_id, event, payload)
  select e.id, p_event, jsonb_build_object('type', p_event, 'created_at', now(), 'workspace_id', ws, 'site_id', p_site, 'data', p_data)
    from sigmere.webhook_endpoints e
   where e.enabled and p_event = any (e.events)
     and ((e.integration_id is null and (e.workspace_id = ws or e.workspace_id = parent))
          or (e.integration_id is not null and exists (
                select 1 from sigmere.api_tokens t where t.integration_id = e.integration_id and t.workspace_id in (ws, parent) and t.revoked_at is null)));
end $$;
revoke all on function sigmere.emit_event(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function sigmere.emit_event(uuid, text, jsonb) to service_role;

-- The public shape of a lead (API and webhooks). No contact details: the CRM already has them, and Sigmere
-- keeps only what the tag may read. Source = the last touch before the lead.
create or replace function sigmere.lead_public(p_lead uuid)
returns jsonb language sql stable security definer set search_path = sigmere, pg_temp as $$
  select jsonb_build_object(
    'id', l.id, 'site_id', l.site_id, 'domain', s.domain, 'ts', l.ts, 'kind', l.kind,
    'sg_vid', l.visitor_id, 'status', l.status, 'outcome_source', l.outcome_source, 'value_cents', l.value_cents,
    'test', l.is_test, 'spam', l.is_spam, 'duplicate_of', l.dedupe_of, 'fsa', l.fsa,
    'source', case when src.id is null then jsonb_build_object('channel', 'direct') else jsonb_build_object(
      'channel', src.channel, 'platform', src.platform, 'confidence', src.confidence, 'campaign_id', src.campaign_id,
      'keyword', src.keyword, 'click_id_type', src.click_id_type,
      'utm', nullif(src.utm, '{}'::jsonb)) end)
    from sigmere.leads l join sigmere.sites s on s.id = l.site_id
    left join sigmere.touches t on t.id = l.last_touch_id
    left join sigmere.sources src on src.id = t.source_id
   where l.id = p_lead;
$$;
revoke all on function sigmere.lead_public(uuid) from public, anon, authenticated;
grant execute on function sigmere.lead_public(uuid) to service_role;

create or replace function sigmere.on_lead_created() returns trigger
language plpgsql security definer set search_path = sigmere, pg_temp as $$
begin
  if not new.is_spam and new.dedupe_of is null then
    perform sigmere.emit_event(new.site_id, 'lead.created', sigmere.lead_public(new.id));
  end if;
  return null;
-- a webhook problem must never stop a lead from being saved
exception when others then
  insert into sigmere.error_log (level, app, route, message) values ('error', 'db', 'trigger leads_webhook', left(sqlerrm, 500));
  return null;
end $$;
drop trigger if exists leads_webhook on sigmere.leads;
create trigger leads_webhook after insert on sigmere.leads for each row execute function sigmere.on_lead_created();

-- Who sent an outcome: 'api:<token prefix>' when it came through the API.
alter table sigmere.outcomes add column if not exists via text;

create or replace function sigmere.on_outcome() returns trigger
language plpgsql security definer set search_path = sigmere, pg_temp as $$
begin
  perform sigmere.emit_event(new.site_id, 'lead.outcome', jsonb_build_object(
    'lead_id', new.lead_id, 'stage', new.stage, 'value_cents', new.value_cents, 'source', new.source, 'via', new.via, 'ts', new.ts,
    'test', (select is_test from sigmere.leads where id = new.lead_id)));
  return null;
exception when others then
  insert into sigmere.error_log (level, app, route, message) values ('error', 'db', 'trigger outcomes_webhook', left(sqlerrm, 500));
  return null;
end $$;
drop trigger if exists outcomes_webhook on sigmere.outcomes;
create trigger outcomes_webhook after insert on sigmere.outcomes for each row execute function sigmere.on_outcome();

create or replace function sigmere.on_site_change() returns trigger
language plpgsql security definer set search_path = sigmere, pg_temp as $$
begin
  if new.accuracy_state is distinct from old.accuracy_state then
    perform sigmere.emit_event(new.id, 'accuracy.changed', jsonb_build_object('domain', new.domain, 'from', old.accuracy_state, 'to', new.accuracy_state));
  end if;
  if new.status = 'silent' and old.status is distinct from 'silent' then
    perform sigmere.emit_event(new.id, 'tag.silent', jsonb_build_object('domain', new.domain, 'last_heartbeat_at', new.last_heartbeat_at));
  end if;
  return null;
exception when others then
  insert into sigmere.error_log (level, app, route, message) values ('error', 'db', 'trigger sites_webhook', left(sqlerrm, 500));
  return null;
end $$;
drop trigger if exists sites_webhook on sigmere.sites;
create trigger sites_webhook after update of accuracy_state, status on sigmere.sites for each row execute function sigmere.on_site_change();
-- trigger functions run only as triggers
revoke all on function sigmere.on_lead_created(), sigmere.on_outcome(), sigmere.on_site_change() from public, anon, authenticated;

-- The API's lead list: newest first, keyset-paged on (ts, id). Test and spam leads only when asked for.
create or replace function sigmere.api_leads(p_site uuid, p_since timestamptz, p_until timestamptz, p_after_ts timestamptz, p_after_id uuid,
  p_limit int, p_test boolean default false, p_spam boolean default false)
returns setof jsonb language sql stable security definer set search_path = sigmere, pg_temp as $$
  select sigmere.lead_public(l.id) from sigmere.leads l
   where l.site_id = p_site
     and (p_since is null or l.ts >= p_since) and (p_until is null or l.ts < p_until)
     and (p_after_ts is null or (l.ts, l.id) < (p_after_ts, p_after_id))
     and (p_test or not l.is_test) and (p_spam or not l.is_spam)
   order by l.ts desc, l.id desc
   limit least(greatest(p_limit, 1), 200);
$$;

-- Hand out due deliveries to one sender at a time (a run that overlaps another skips what it's sending).
create or replace function sigmere.claim_webhook_deliveries(p_limit int default 100)
returns setof sigmere.webhook_deliveries language sql security definer set search_path = sigmere, pg_temp as $$
  update sigmere.webhook_deliveries d set next_attempt_at = now() + interval '5 minutes'
   where d.id in (select id from sigmere.webhook_deliveries where status = 'pending' and next_attempt_at <= now()
                   order by next_attempt_at limit p_limit for update skip locked)
  returning d.*;
$$;
revoke all on function sigmere.api_leads(uuid, timestamptz, timestamptz, timestamptz, uuid, int, boolean, boolean),
  sigmere.claim_webhook_deliveries(int) from public, anon, authenticated;
grant execute on function sigmere.api_leads(uuid, timestamptz, timestamptz, timestamptz, uuid, int, boolean, boolean),
  sigmere.claim_webhook_deliveries(int) to service_role;

-- The agency a workspace belongs to, for its own people: name always, white-label only when switched on.
-- (Clients aren't members of the agency, so they can't read its row directly.)
create or replace function sigmere.workspace_agency(p_ws uuid)
returns jsonb language sql stable security definer set search_path = sigmere, pg_temp as $$
  select case when sigmere.is_member(p_ws) then (
    select jsonb_build_object('id', a.id, 'name', a.name,
             'white_label', case when coalesce((a.white_label->>'enabled')::boolean, false) then a.white_label end)
      from sigmere.workspaces w join sigmere.workspaces a on a.id = w.parent_workspace_id where w.id = p_ws) end;
$$;
revoke all on function sigmere.workspace_agency(uuid) from public, anon;
grant execute on function sigmere.workspace_agency(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Row-level security: admins see their keys, apps and endpoints (never the hashes); writes go through the
-- app's server actions with the service role after an admin check.
-- ---------------------------------------------------------------------------
alter table sigmere.integrations enable row level security;
alter table sigmere.api_tokens enable row level security;
alter table sigmere.connect_codes enable row level security;
alter table sigmere.webhook_endpoints enable row level security;
alter table sigmere.webhook_deliveries enable row level security;

revoke all on sigmere.integrations, sigmere.api_tokens, sigmere.connect_codes, sigmere.webhook_endpoints, sigmere.webhook_deliveries from authenticated, anon;
grant select (id, workspace_id, name, client_id, redirect_uris, scopes, created_by, created_at, revoked_at) on sigmere.integrations to authenticated;
grant select (id, workspace_id, kind, name, prefix, scopes, integration_id, created_by, created_at, last_used_at, revoked_at) on sigmere.api_tokens to authenticated;
grant select on sigmere.webhook_endpoints, sigmere.webhook_deliveries to authenticated;

create policy integrations_read on sigmere.integrations for select to authenticated using (sigmere.can_admin(workspace_id));
create policy api_tokens_read on sigmere.api_tokens for select to authenticated using (sigmere.can_admin(workspace_id));
create policy webhook_endpoints_read on sigmere.webhook_endpoints for select to authenticated using (sigmere.can_admin(workspace_id));
create policy webhook_deliveries_read on sigmere.webhook_deliveries for select to authenticated
  using (exists (select 1 from sigmere.webhook_endpoints e where e.id = endpoint_id and sigmere.can_admin(e.workspace_id)));
-- connect_codes: no user policies (service role only)

-- ---------------------------------------------------------------------------
-- Schedule: every minute pg_cron asks the app to send due webhooks; old deliveries are pruned daily.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net')
     and exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_extension where extname = 'supabase_vault') then
    perform cron.schedule('sigmere-webhooks', '* * * * *', $job$
      select net.http_post(
        url := 'https://app.sigmere.com/api/jobs/webhooks',
        headers := jsonb_build_object('authorization', 'Bearer ' || sigmere.cron_secret(), 'content-type', 'application/json'),
        body := '{}'::jsonb,
        timeout_milliseconds := 55000)
      where exists (select 1 from sigmere.webhook_deliveries where status = 'pending' and next_attempt_at <= now())
    $job$);
    perform cron.schedule('sigmere-webhooks-prune', '17 4 * * *', $job$
      delete from sigmere.webhook_deliveries where created_at < now() - interval '30 days';
      delete from sigmere.connect_codes where expires_at < now() - interval '1 day';
    $job$);
  end if;
end $$;
