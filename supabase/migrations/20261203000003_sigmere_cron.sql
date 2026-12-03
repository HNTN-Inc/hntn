-- Enable pg_cron (approved by John, Dec 3 2026) and schedule the jobs earlier migrations skipped.
-- Skipped where pg_cron isn't available (local test Postgres).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('sigmere-event-partitions', '15 3 * * *', 'select sigmere.ensure_event_partitions(2)');
    perform cron.schedule('sigmere-silent-sites', '7 * * * *', 'select sigmere.mark_silent_sites()');
  end if;
end $$;
