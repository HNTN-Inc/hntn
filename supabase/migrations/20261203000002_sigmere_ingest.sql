-- Sigmere v1 · Phase 1 · ingest
-- One call per tag batch. The collect endpoint (service role) prepares and validates the batch
-- (bots, origin, consent, safe fields, source rules, spam); this function writes it, sessionises,
-- dedupes, catches repeated submissions and merges visitors across devices.

alter table sigmere.leads
  add column email_sha256 text,
  add column phone_sha256 text;
create index on sigmere.leads (site_id, visitor_id, ts desc);
create index on sigmere.leads (site_id, email_sha256) where email_sha256 is not null;
create index on sigmere.leads (site_id, phone_sha256) where phone_sha256 is not null;
create index on sigmere.visitors (site_id, (identity_hashes->>'email_sha256')) where identity_hashes ? 'email_sha256';
create index on sigmere.visitors (site_id, (identity_hashes->>'phone_sha256')) where identity_hashes ? 'phone_sha256';

create or replace function sigmere.ingest(p jsonb)
returns jsonb
language plpgsql security definer set search_path = sigmere, pg_temp as $$
declare
  v_site uuid := (p->>'site_id')::uuid;
  v_vid text := p->>'visitor_id';
  v_sid text := p->>'session_id';
  v_min timestamptz;
  v_max timestamptz;
  v_pages int;
  v_engaged bigint;
  v_landing text;
  v_source uuid;
  v_first_touch uuid;
  v_last_touch uuid;
  v_dupe uuid;
  v_recent int;
  v_spam boolean;
  v_reason text;
  v_ts timestamptz;
  v_other text;
  l jsonb;
  n_events int := 0;
  n_leads int := 0;
begin
  if v_site is null or v_vid is null or v_sid is null then
    raise exception 'site_id, visitor_id and session_id are required';
  end if;

  -- Events
  insert into events (site_id, visitor_id, session_id, ts, type, url, path, referrer, props,
                      device, browser, in_app, country, region, city, fsa_approx, consent_state)
  select v_site, v_vid, v_sid, (e->>'ts')::timestamptz, (e->>'type')::event_type, e->>'url', e->>'path', e->>'referrer',
         coalesce(e->'props', '{}'::jsonb), p->>'device', p->>'browser', p->>'in_app', p->>'country', p->>'region',
         p->>'city', p->>'fsa_approx', coalesce(p->>'consent_state', 'unknown')
  from jsonb_array_elements(coalesce(p->'events', '[]'::jsonb)) e;
  get diagnostics n_events = row_count;

  select min((e->>'ts')::timestamptz), max((e->>'ts')::timestamptz),
         count(*) filter (where e->>'type' = 'pageview'),
         coalesce(sum(nullif(e->'props'->>'eng', '')::bigint) filter (where e->>'type' = 'heartbeat'), 0),
         (array_agg(e->>'path' order by (e->>'ts')::timestamptz) filter (where e->>'type' = 'pageview'))[1]
    into v_min, v_max, v_pages, v_engaged, v_landing
  from jsonb_array_elements(coalesce(p->'events', '[]'::jsonb)) e;
  v_min := coalesce(v_min, now());
  v_max := coalesce(v_max, now());

  -- Visitor
  insert into visitors (site_id, id, first_seen, last_seen)
  values (v_site, v_vid, v_min, v_max)
  on conflict (site_id, id) do update
    set last_seen = greatest(visitors.last_seen, excluded.last_seen),
        first_seen = least(visitors.first_seen, excluded.first_seen);

  -- Session (the tag keeps the id; 30 min idle starts a new one)
  insert into sessions (site_id, id, visitor_id, started_at, ended_at, landing_path, pages, engaged_ms, device)
  values (v_site, v_sid, v_vid, v_min, v_max, v_landing, v_pages, v_engaged, p->>'device')
  on conflict (site_id, id) do update
    set started_at = least(sessions.started_at, excluded.started_at),
        ended_at = greatest(sessions.ended_at, excluded.ended_at),
        pages = sessions.pages + excluded.pages,
        engaged_ms = sessions.engaged_ms + excluded.engaged_ms,
        landing_path = coalesce(sessions.landing_path, excluded.landing_path);

  -- Source and touch: once per session
  if jsonb_typeof(p->'source') = 'object' then
    select source_id into v_source from sessions where site_id = v_site and id = v_sid;
    if v_source is null then
      insert into sources (site_id, channel, platform, click_id_type, click_id, campaign_id, utm, confidence, detected_by)
      values (v_site, (p->'source'->>'channel')::channel, p->'source'->>'platform', p->'source'->>'click_id_type',
              p->'source'->>'click_id', p->'source'->>'campaign_id', coalesce(p->'source'->'utm', '{}'::jsonb),
              coalesce((p->'source'->>'confidence')::confidence, 'unknown'), p->'source'->>'detected_by')
      returning id into v_source;
      insert into touches (site_id, visitor_id, session_id, source_id, ts, position)
      values (v_site, v_vid, v_sid, v_source, v_min,
              (select count(*) from touches t where t.site_id = v_site and t.visitor_id = v_vid));
      update sessions set source_id = v_source where site_id = v_site and id = v_sid;
      update visitors
         set first_source_id = coalesce(first_source_id, v_source),
             latest_source_id = v_source
       where site_id = v_site and id = v_vid;
    end if;
  end if;

  -- Leads
  for l in select * from jsonb_array_elements(coalesce(p->'leads', '[]'::jsonb)) loop
    v_ts := (l->>'ts')::timestamptz;
    v_spam := coalesce((l->>'is_spam')::boolean, false);
    v_reason := l->>'spam_reason';

    -- Repeated submissions: a 4th form from the same visitor within an hour is spam.
    if not v_spam and l->>'kind' = 'form' then
      select count(*) into v_recent from leads
       where site_id = v_site and visitor_id = v_vid and kind = 'form' and ts > v_ts - interval '1 hour';
      if v_recent >= 3 then v_spam := true; v_reason := 'repeated'; end if;
    end if;

    -- Dedupe: same visitor + kind, or same email/phone, within 24 h → points at the first one.
    select id into v_dupe from leads
     where site_id = v_site and dedupe_of is null and is_spam = false
       and ts > v_ts - interval '24 hours' and ts <= v_ts
       and ((visitor_id = v_vid and kind = (l->>'kind')::lead_kind)
         or (l->>'email_sha256' is not null and email_sha256 = l->>'email_sha256')
         or (l->>'phone_sha256' is not null and phone_sha256 = l->>'phone_sha256'))
     order by ts
     limit 1;

    select id into v_first_touch from touches where site_id = v_site and visitor_id = v_vid order by ts, position limit 1;
    select id into v_last_touch from touches where site_id = v_site and visitor_id = v_vid order by ts desc, position desc limit 1;

    insert into leads (site_id, visitor_id, session_id, kind, ts, fields_safe, postal_code, fsa, is_spam, spam_reason,
                       dedupe_of, first_touch_id, last_touch_id, is_test, email_sha256, phone_sha256)
    values (v_site, v_vid, v_sid, (l->>'kind')::lead_kind, v_ts, coalesce(l->'fields_safe', '{}'::jsonb),
            l->>'postal_code', l->>'fsa', v_spam, v_reason, v_dupe, v_first_touch, v_last_touch,
            coalesce((l->>'is_test')::boolean, false), l->>'email_sha256', l->>'phone_sha256');
    n_leads := n_leads + 1;

    -- Identity: hashes only. Cross-device merge only when the same email/phone hash is on two visitors.
    if l->>'email_sha256' is not null or l->>'phone_sha256' is not null then
      update visitors
         set identity_hashes = identity_hashes
               || jsonb_strip_nulls(jsonb_build_object('email_sha256', l->>'email_sha256', 'phone_sha256', l->>'phone_sha256'))
       where site_id = v_site and id = v_vid;
      select v.id into v_other from visitors v
       where v.site_id = v_site and v.id <> v_vid and v.merged_into is null
         and ((l->>'email_sha256' is not null and v.identity_hashes->>'email_sha256' = l->>'email_sha256')
           or (l->>'phone_sha256' is not null and v.identity_hashes->>'phone_sha256' = l->>'phone_sha256'))
       order by v.first_seen
       limit 1;
      if v_other is not null then
        -- The newer visitor points at the older one.
        update visitors set merged_into = v_other
         where site_id = v_site and id = v_vid
           and first_seen >= (select first_seen from visitors where site_id = v_site and id = v_other);
        update visitors set merged_into = v_vid
         where site_id = v_site and id = v_other
           and first_seen > (select first_seen from visitors where site_id = v_site and id = v_vid);
      end if;
    end if;
  end loop;

  -- The tag is alive
  update sites set status = 'live', last_heartbeat_at = now()
   where id = v_site and (status <> 'live' or last_heartbeat_at is null or last_heartbeat_at < now() - interval '1 minute');

  return jsonb_build_object('events', n_events, 'leads', n_leads);
end $$;

-- Lightweight "is the tag installed" ping (onboarding turns green on the first one).
create or replace function sigmere.heartbeat(p_site_id uuid)
returns void
language sql security definer set search_path = sigmere, pg_temp as $$
  update sites set status = 'live', last_heartbeat_at = now()
   where id = p_site_id and (status <> 'live' or last_heartbeat_at is null or last_heartbeat_at < now() - interval '1 minute');
$$;

revoke all on function sigmere.ingest(jsonb), sigmere.heartbeat(uuid) from public, anon, authenticated;
grant execute on function sigmere.ingest(jsonb), sigmere.heartbeat(uuid) to service_role;

-- A site whose tag has been quiet for 24 h is "silent" (alert in Phase 3).
create or replace function sigmere.mark_silent_sites()
returns void
language sql security definer set search_path = sigmere, pg_temp as $$
  update sites set status = 'silent'
   where status = 'live' and last_heartbeat_at < now() - interval '24 hours';
$$;
revoke all on function sigmere.mark_silent_sites() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('sigmere-silent-sites', '7 * * * *', 'select sigmere.mark_silent_sites()');
  end if;
end $$;
