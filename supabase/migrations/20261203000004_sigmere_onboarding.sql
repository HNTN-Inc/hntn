-- Sigmere v1 · Phase 2 · onboarding + benchmarks v1

-- Onboarding progress and the business read
alter table sigmere.sites
  add column onboarded_at timestamptz,
  add column profile_read_at timestamptz,
  add column estimate_approved boolean not null default false;

-- Benchmarks can also be set per FSA (households, income)
-- (geo_level already includes 'fsa'.)
create index on sigmere.benchmarks (metric, industry, geo_level, geo_code);

-- Network rates, nightly: only groups of 5+ businesses, never one business's number on its own.
-- v1 metric: visits that become leads (real, non-spam, non-test, non-duplicate leads / sessions, last 90 days),
-- per industry and province, and per industry for Canada. A site needs 100+ sessions to count.
create or replace function sigmere.compute_network_benchmarks()
returns int
language plpgsql security definer set search_path = sigmere, pg_temp as $$
declare n int := 0;
begin
  delete from benchmarks where source = 'sigmere_network' and metric = 'visit_to_lead';
  with per_site as (
    select s.id, s.industry, s.region, s.country,
           (select count(*) from sessions x where x.site_id = s.id and x.started_at > now() - interval '90 days') as visits,
           (select count(*) from leads l where l.site_id = s.id and l.ts > now() - interval '90 days'
              and not l.is_spam and not l.is_test and l.dedupe_of is null) as leads
      from sites s
     where s.industry is not null and s.status in ('live', 'silent')
  ), rated as (
    select industry, region, country, leads::numeric / visits as rate from per_site where visits >= 100
  ), groups as (
    select industry, 'region'::geo_level as lvl, upper(region) as code, rate from rated where region is not null
    union all
    select industry, 'country'::geo_level, upper(country), rate from rated where country is not null
  )
  insert into benchmarks (industry, geo_level, geo_code, metric, p25, p50, p75, n, source, as_of)
  select industry, lvl, code, 'visit_to_lead',
         percentile_cont(0.25) within group (order by rate),
         percentile_cont(0.5) within group (order by rate),
         percentile_cont(0.75) within group (order by rate),
         count(*), 'sigmere_network', current_date
    from groups group by industry, lvl, code having count(*) >= 5;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function sigmere.compute_network_benchmarks() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('sigmere-network-benchmarks', '20 4 * * *', 'select sigmere.compute_network_benchmarks()');
  end if;
end $$;
