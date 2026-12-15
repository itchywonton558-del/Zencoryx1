-- 2026-12-15 (session 81426333): the deployed desk-api discovery insert writes
-- z7_events.market_count (present in live-markets.json, which the edge function
-- validates and persists), but the column was never added to the table. PostgREST
-- rejected every write with PGRST204 "Could not find the 'market_count' column of
-- 'z7_events' in the schema cache", so z7_events/z7_markets stayed empty and the
-- quotes collector reported tracked=0 / need_discovery=true forever.
-- Additive and nullable: existing rows (none) and older writers are unaffected.
alter table public.z7_events add column if not exists market_count integer;

comment on column public.z7_events.market_count is
  'Child market count for the event (live-markets.json events[].market_count). Added 2026-12-15; nullable so historical or partial rows stay valid.';
