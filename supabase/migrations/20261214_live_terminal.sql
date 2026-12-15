-- Zencoryx1 autonomous Kalshi DEMO terminal (session arena-7c04567a).
-- Isolated z7_* namespace: preserves all earlier sessions' schemas and tables.
-- Official API: https://external-api.demo.kalshi.co/trade-api/v2
-- Lifecycle: https://docs.kalshi.com/getting_started/market_lifecycle
-- Cron: https://supabase.com/docs/guides/cron

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create table if not exists public.z7_jobs (
  name text primary key,
  lease_until timestamptz not null default 'epoch',
  last_started_at timestamptz,
  last_success_at timestamptz,
  last_duration_ms integer,
  last_error text,
  run_count bigint not null default 0,
  metadata jsonb not null default '{}'::jsonb
);
insert into public.z7_jobs (name) values ('quotes'), ('discover'), ('account')
on conflict (name) do nothing;

create table if not exists public.z7_collector_tokens (
  singleton boolean primary key default true check (singleton),
  token uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now()
);
insert into public.z7_collector_tokens (singleton) values (true) on conflict (singleton) do nothing;

create table if not exists public.z7_series (
  ticker text primary key,
  title text not null,
  primary_category text,
  categories text[] not null default '{}',
  tags text[] not null default '{}',
  topic text not null check (topic in ('gas','elections','culture','crypto','golf')),
  classification_method text not null,
  classification_evidence text not null,
  fee_type text,
  fee_multiplier numeric(12,6),
  volume_fp numeric(24,4),
  settlement_sources jsonb not null default '[]'::jsonb,
  contract_url text,
  contract_terms_url text,
  source_url text not null,
  cataloged_at timestamptz not null default now()
);

create table if not exists public.z7_events (
  event_ticker text primary key,
  series_ticker text not null,
  topic text not null check (topic in ('gas','elections','culture','crypto','golf')),
  title text not null,
  sub_title text,
  category text,
  mutually_exclusive boolean,
  settlement_sources jsonb not null default '[]'::jsonb,
  strike_date timestamptz,
  strike_period text,
  volume_24h_fp numeric(24,4),
  dollar_volume_24h numeric(28,4),
  lifetime_dollar_volume numeric(28,4),
  open_interest_dollars numeric(28,4),
  estimated_turnover_24h numeric(28,4),
  topic_rank integer,
  is_tracked boolean not null default false,
  discovered_at timestamptz not null default now(),
  last_open_scan_at timestamptz,
  tracking_stopped_at timestamptz,
  all_finalized_at timestamptz,
  source_url text not null,
  website_url text not null,
  updated_at timestamptz not null default now()
);
create index if not exists z7_events_topic_rank_idx on public.z7_events (topic, is_tracked, topic_rank, dollar_volume_24h desc);
create index if not exists z7_events_unresolved_idx on public.z7_events (is_tracked, all_finalized_at) where is_tracked and all_finalized_at is null;

create table if not exists public.z7_markets (
  ticker text primary key,
  event_ticker text not null references public.z7_events(event_ticker) on delete cascade,
  series_ticker text not null,
  topic text not null check (topic in ('gas','elections','culture','crypto','golf')),
  title text not null,
  subtitle text,
  yes_sub_title text,
  market_type text not null default 'binary',
  status text not null,
  result text,
  open_time timestamptz,
  close_time timestamptz,
  expected_expiration_time timestamptz,
  latest_expiration_time timestamptz,
  settlement_ts timestamptz,
  settlement_value_dollars numeric(12,4),
  expiration_value text,
  rules_primary text,
  yes_bid_dollars numeric(8,4),
  yes_ask_dollars numeric(8,4),
  no_bid_dollars numeric(8,4),
  no_ask_dollars numeric(8,4),
  yes_bid_size_fp numeric(24,4),
  yes_ask_size_fp numeric(24,4),
  last_price_dollars numeric(8,4),
  previous_price_dollars numeric(8,4),
  mark_dollars numeric(8,4),
  mark_basis text,
  volume_fp numeric(24,4),
  volume_24h_fp numeric(24,4),
  open_interest_fp numeric(24,4),
  notional_value_dollars numeric(12,4),
  dollar_volume_24h numeric(28,4),
  lifetime_dollar_volume numeric(28,4),
  estimated_turnover_24h numeric(28,4),
  fee_multiplier numeric(12,6),
  is_quote_tracked boolean not null default false,
  exchange_index integer,
  upstream_updated_time timestamptz,
  observed_at timestamptz not null default now(),
  source_url text not null,
  website_url text not null
);
create index if not exists z7_markets_event_idx on public.z7_markets (event_ticker, dollar_volume_24h desc);
create index if not exists z7_markets_tracked_idx on public.z7_markets (is_quote_tracked, ticker) where is_quote_tracked;
create index if not exists z7_markets_resolution_idx on public.z7_markets (topic, status, settlement_ts desc);

create table if not exists public.z7_ticks (
  ticker text not null references public.z7_markets(ticker) on delete cascade,
  observed_at timestamptz not null,
  mark_dollars numeric(8,4),
  mark_basis text,
  last_price_dollars numeric(8,4),
  previous_price_dollars numeric(8,4),
  yes_bid_dollars numeric(8,4),
  yes_ask_dollars numeric(8,4),
  volume_24h_fp numeric(24,4),
  dollar_volume_24h numeric(28,4),
  source_url text not null,
  primary key (ticker, observed_at)
);
create index if not exists z7_ticks_time_idx on public.z7_ticks (observed_at desc);

create table if not exists public.z7_swings (
  id bigint generated always as identity primary key,
  ticker text not null references public.z7_markets(ticker) on delete cascade,
  event_ticker text not null references public.z7_events(event_ticker) on delete cascade,
  topic text not null check (topic in ('gas','elections','culture','crypto','golf')),
  detection_method text not null check (detection_method in ('official_previous_trade','rolling_last_trade')),
  baseline_at timestamptz not null,
  observed_at timestamptz not null,
  window_seconds numeric(12,3),
  from_price numeric(8,4) not null,
  to_price numeric(8,4) not null,
  delta numeric(8,4) not null check (abs(delta) >= 0.1000),
  direction text not null check (direction in ('up','down')),
  model_score integer not null,
  model_components jsonb not null default '{}'::jsonb,
  model_liked boolean not null default false,
  model_version text not null,
  candidate_side text,
  candidate_entry numeric(8,4),
  gross_payoff_roi numeric(12,4),
  expected_roi numeric(12,4),
  context_links jsonb not null default '[]'::jsonb,
  causality_verified boolean not null default false,
  source_url text not null,
  event_source_url text not null,
  website_url text not null,
  unique (ticker, detection_method, baseline_at, observed_at)
);
create index if not exists z7_swings_feed_idx on public.z7_swings (observed_at desc, model_liked);

create table if not exists public.z7_swing_state (
  ticker text primary key references public.z7_markets(ticker) on delete cascade,
  anchor_price_ticks integer not null check (anchor_price_ticks > 0 and anchor_price_ticks < 10000),
  anchor_at timestamptz not null,
  last_seen_trade_ticks integer not null check (last_seen_trade_ticks > 0 and last_seen_trade_ticks < 10000),
  last_alert_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.z7_sim_trades (
  id uuid primary key default gen_random_uuid(),
  strategy text not null,
  trade_type text not null,
  topic text not null check (topic in ('gas','elections','culture','crypto','golf')),
  event_ticker text not null,
  ticker text not null,
  side text not null check (side in ('yes','no')),
  quantity numeric(16,4) not null check (quantity > 0),
  entry_price numeric(8,4) not null check (entry_price > 0 and entry_price < 1),
  entry_fee_estimate numeric(12,4) not null default 0,
  opened_at timestamptz not null,
  swing_id bigint references public.z7_swings(id) on delete set null,
  exit_price numeric(8,4),
  exit_fee_estimate numeric(12,4),
  closed_at timestamptz,
  exit_reason text,
  realized_pnl numeric(16,4),
  status text not null default 'open' check (status in ('open','closed','resolved')),
  source_url text not null,
  fee_source_url text not null default 'https://kalshi.com/fee-schedule'
);
create unique index if not exists z7_one_open_strategy_market_idx on public.z7_sim_trades (strategy, ticker) where status = 'open';
create index if not exists z7_sim_analysis_idx on public.z7_sim_trades (topic, strategy, trade_type, status, closed_at desc);

create table if not exists public.z7_backtests (
  id uuid primary key default gen_random_uuid(),
  strategy text not null,
  data_start timestamptz not null,
  data_end timestamptz not null,
  tick_count integer not null,
  trade_count integer not null,
  closed_trade_count integer not null,
  win_count integer,
  win_rate numeric(8,6),
  starting_equity numeric(16,4) not null,
  ending_equity numeric(16,4) not null,
  realized_pnl numeric(16,4) not null,
  max_drawdown numeric(16,4) not null,
  assumptions jsonb not null,
  source_url text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.z7_demo_orders (
  client_order_id text primary key,
  order_id text unique,
  strategy text not null,
  topic text not null,
  event_ticker text not null,
  ticker text not null,
  request_payload jsonb not null,
  response_payload jsonb,
  status text not null,
  fill_count numeric(16,4),
  remaining_count numeric(16,4),
  average_fill_price numeric(12,6),
  average_fee_paid numeric(12,6),
  submitted_at timestamptz not null default now(),
  reconciled_at timestamptz,
  source_url text not null,
  schema_source_url text not null default 'https://docs.kalshi.com/api-reference/orders/create-order-v2'
);

create table if not exists public.z7_account_snapshots (
  id bigint generated always as identity primary key,
  captured_at timestamptz not null default now(),
  environment text not null default 'demo' check (environment = 'demo'),
  balance_dollars numeric(20,4),
  portfolio_value_dollars numeric(20,4),
  balance_payload jsonb not null,
  positions_payload jsonb not null,
  orders_payload jsonb not null,
  fills_payload jsonb not null,
  settlements_payload jsonb not null default '{}'::jsonb,
  source_urls text[] not null
);
create index if not exists z7_account_time_idx on public.z7_account_snapshots (captured_at desc);

create table if not exists public.z7_flags (
  code text primary key,
  severity text not null check (severity in ('critical','high','medium','low','info')),
  area text not null,
  title text not null,
  finding text not null,
  impact text not null,
  recommended_action text not null,
  status text not null default 'open' check (status in ('open','mitigated','resolved','accepted')),
  source_url text not null,
  evidence_url text,
  first_seen_at timestamptz not null default now(),
  last_checked_at timestamptz not null default now()
);

insert into public.z7_flags (code, severity, area, title, finding, impact, recommended_action, status, source_url, evidence_url) values
('Z7-001','critical','Security','Private demo signing key was exposed in chat','The user-supplied private key is present in conversation history; it is not stored in this repository. A parallel session placed it in Supabase server secrets and authenticated reads work.','Anyone with the exposed key can sign requests until it is revoked. Demo-only scope limits financial exposure but not account integrity.','Revoke/rotate the key in Kalshi Demo Account & security > API Keys, then replace only the server secret. Never embed it in browser code.','open','https://docs.kalshi.com/getting_started/api_keys','https://demo.kalshi.co/'),
('Z7-002','high','Order API','Legacy server still uses removed v1 order route','server/index.js posts to /portfolio/orders; official Create Order V2 uses /portfolio/events/orders and requires time_in_force plus self_trade_prevention_type. server/server.js uses the V2 path but omits required self_trade_prevention_type.','Legacy submissions return 410 Gone or 400 and cannot be represented as working demo execution.','Route all execution through the tested V2 adapter and reconcile remaining_count/fills.','mitigated','https://docs.kalshi.com/api-reference/orders/create-order-v2','https://github.com/itchywonton558-del/Zencoryx1/blob/main/server/index.js'),
('Z7-003','high','Market ranking','Existing prototype confuses per-contract notional with event dollar activity','Root app.js uses notional_value_dollars directly as market activity and limits open-market discovery to newest pages. Live API rows show $1.0000 notional even at zero volume.','Zero-volume newly created markets can outrank genuinely active older events.','Aggregate volume_24h_fp * notional_value_dollars across every market in an event after a complete open-market scan.','mitigated','https://docs.kalshi.com/api-reference/market/get-markets','https://github.com/itchywonton558-del/Zencoryx1/blob/main/app.js'),
('Z7-004','high','Publishing','Earlier dual Pages publishers were consolidated','Earlier revisions had automatic legacy main:/ publishing plus a docs/ deployment workflow. Current main uses legacy main:/ for delivery and pages.yml (Validate Dashboard) for validation only.','The earlier last-writer-wins deployment race is removed; public terminal links must use /docs/terminal/ on GitHub Pages and /terminal/ on Vercel.','Keep one delivery source and verify both public path layouts after merge.','resolved','https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site','https://github.com/itchywonton558-del/Zencoryx1/blob/main/.github/workflows/pages.yml'),
('Z7-005','medium','Vercel','Connector rejected first API deployment settings','The Vercel create_deployment connector rejected projectSettings both as an object and encoded string for a new isolated backend project. Existing static Vercel project remains healthy.','The tested Node adapter cannot be deployed through that connector call without manual/API follow-up.','Use the deployed Supabase Edge Function for the live desk; retry Vercel API deployment after connector schema support is corrected.','mitigated','https://vercel.com/docs/rest-api/reference/endpoints/deployments/create-a-new-deployment','https://vercel.com/dashboard'),
('Z7-006','medium','Streaming','REST polling is not a tick-complete WebSocket feed','Kalshi caches REST responses briefly and requires authenticated WebSocket handshakes. Supabase Edge Functions are request-scoped, so the collector uses scheduled REST plus browser refresh.','Brief intra-interval moves can be missed; seconds charts show observed ticks, not an exchange-complete tape.','Run a small persistent WebSocket worker for ticker/trade/orderbook_delta and reconcile against REST on reconnect.','open','https://docs.kalshi.com/getting_started/quick_start_websockets','https://docs.kalshi.com/api-reference/market/get-markets'),
('Z7-007','medium','Causality','Context links do not prove why a price moved','Event settlement_sources are official determination sources, not verified timestamped news catalysts.','Attributing a jump to a linked article without matching publication time and market reaction would be speculative.','Label every context link non-causal; add a timestamp-matched news ingest before asserting catalysts.','accepted','https://docs.kalshi.com/api-reference/events/get-events',null),
('Z7-008','medium','Model','Selective feed is an execution-quality heuristic, not calibrated expected ROI','No trained/calibrated probability model or out-of-sample edge estimate is available. The selective feed scores liquidity, activity, spread, move size and horizon.','Calling its gross winning payoff an expected ROI would overstate model evidence.','Keep expected_roi blank; run walk-forward calibration before enabling model-driven size.','accepted','https://docs.kalshi.com/api-reference/market/get-markets',null),
('Z7-009','info','Environment','Demo market activity is not production Kalshi activity','All tracked prices, balances and orders come from external-api.demo.kalshi.co; demo and production credentials/environments are separate.','Demo fills and liquidity do not establish production execution quality or profitability.','Keep DEMO labels on every view and never route to production hosts.','accepted','https://docs.kalshi.com/getting_started/api_environments',null),
('Z7-010','critical','Security','Legacy public demo-order function lacked caller authorization','A non-ordering empty-body probe to the public kalshi/order function returned 400 ticker_required while KALSHI_ALLOW_DEMO_ORDERS=1, proving request validation was reachable without an application caller credential.','Any internet caller who learned a demo ticker could submit orders against the shared demo balance.','Disable the legacy public write gateway; keep automated V2 writes exclusively inside the token-protected collector with cost and daily caps.','mitigated','https://docs.kalshi.com/getting_started/quick_start_authenticated_requests','https://github.com/itchywonton558-del/Zencoryx1/blob/main/supabase/functions/kalshi/index.ts'),
('Z7-011','medium','Runtime','Initial full-universe discovery exceeded scale/resource limits','Request 132 returned HTTP 546 after caching 6,096 series; a later bounded-memory run proved the demo has >120,000 open non-MVE markets, mostly outside the five topics.','Retaining or scanning the entire raw market universe wastes isolate memory/time and delays rankings.','Stream open event metadata, enrich only in-scope events in bounded nested-market batches, retain five leaders/topic plus unresolved leaders, and fail closed on incomplete batches.','mitigated','https://supabase.com/docs/guides/functions','https://github.com/itchywonton558-del/Zencoryx1/blob/arena/7c04567a-zencoryx1/backend/edge/desk-api-entry.mjs')
on conflict (code) do update set last_checked_at = now(), finding = excluded.finding, status = excluded.status;

-- Private tables are readable/writable only through the service role or migration owner.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'z7_jobs','z7_collector_tokens','z7_series','z7_events','z7_markets','z7_ticks',
    'z7_swings','z7_swing_state','z7_sim_trades','z7_backtests','z7_demo_orders','z7_account_snapshots','z7_flags'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from anon, authenticated', table_name);
  end loop;
end $$;

create or replace function public.z7_claim_job(p_name text, p_ttl_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  claimed boolean;
begin
  if p_ttl_seconds < 5 or p_ttl_seconds > 3600 then
    raise exception 'invalid lease ttl';
  end if;
  update public.z7_jobs
     set lease_until = now() + make_interval(secs => p_ttl_seconds),
         last_started_at = now(),
         run_count = run_count + 1
   where name = p_name and lease_until <= now()
  returning true into claimed;
  return coalesce(claimed, false);
end;
$$;

create or replace function public.z7_finish_job(p_name text, p_duration_ms integer, p_error text default null, p_metadata jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.z7_jobs
     set lease_until = 'epoch',
         last_duration_ms = p_duration_ms,
         last_error = p_error,
         last_success_at = case when p_error is null then now() else last_success_at end,
         metadata = coalesce(p_metadata, '{}'::jsonb)
   where name = p_name;
$$;

create or replace function public.z7_invoke_collector(p_mode text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  collector_token uuid;
  request_id bigint;
begin
  if p_mode not in ('quotes','discover','account') then
    raise exception 'invalid collector mode';
  end if;
  select token into collector_token from public.z7_collector_tokens where singleton;
  select net.http_post(
    url := 'https://feaxzaenefobyfiuyyur.supabase.co/functions/v1/desk-api/collect?mode=' || p_mode,
    headers := jsonb_build_object('Content-Type','application/json','x-desk-collector-key',collector_token::text),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) into request_id;
  return request_id;
end;
$$;

revoke all on function public.z7_claim_job(text,integer) from public, anon, authenticated;
revoke all on function public.z7_finish_job(text,integer,text,jsonb) from public, anon, authenticated;
revoke all on function public.z7_invoke_collector(text) from public, anon, authenticated;
grant execute on function public.z7_claim_job(text,integer) to service_role;
grant execute on function public.z7_finish_job(text,integer,text,jsonb) to service_role;
grant execute on function public.z7_invoke_collector(text) to service_role;

do $schedule$
declare
  existing_id bigint;
begin
  for existing_id in select jobid from cron.job where jobname in ('z7-quotes-15s','z7-discover-5m','z7-account-60s','z7-maintenance-daily') loop
    perform cron.unschedule(existing_id);
  end loop;
  perform cron.schedule('z7-quotes-15s', '15 seconds', 'select public.z7_invoke_collector(''quotes'')');
  perform cron.schedule('z7-discover-5m', '*/5 * * * *', 'select public.z7_invoke_collector(''discover'')');
  perform cron.schedule('z7-account-60s', '* * * * *', 'select public.z7_invoke_collector(''account'')');
  perform cron.schedule('z7-maintenance-daily', '17 4 * * *', $sql$delete from public.z7_ticks where observed_at < now() - interval '7 days'; delete from public.z7_account_snapshots where captured_at < now() - interval '30 days';$sql$);
end $schedule$;
