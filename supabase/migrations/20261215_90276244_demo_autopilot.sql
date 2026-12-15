-- Session 90276244 isolated H1a DEMO forward pilot.
-- Pre-registration SHA-256: 586b343547e38555ae374112dc8344019acfa1280f6be3ab6c061b27b86bc572
-- Execution is deliberately disabled until a merged commit is recorded.

create table if not exists public.demo_autopilot_control (
  singleton boolean primary key default true check (singleton),
  execute_enabled boolean not null default false,
  kill_switch boolean not null default false,
  preregistration_sha256 text not null check (preregistration_sha256 ~ '^[0-9a-f]{64}$'),
  preregistration_commit text,
  registered_at timestamptz not null default '2026-12-15T18:38:36Z',
  pilot_ends_at timestamptz not null default '2026-12-29T18:38:36Z',
  updated_at timestamptz not null default now()
);
insert into public.demo_autopilot_control (singleton, preregistration_sha256)
values (true, '586b343547e38555ae374112dc8344019acfa1280f6be3ab6c061b27b86bc572')
on conflict (singleton) do nothing;

create table if not exists public.demo_autopilot_jobs (
  name text primary key,
  lease_until timestamptz not null default 'epoch',
  lease_token uuid,
  last_started_at timestamptz,
  last_success_at timestamptz,
  last_duration_ms integer,
  last_error text,
  run_count bigint not null default 0,
  metadata jsonb not null default '{}'::jsonb
);
insert into public.demo_autopilot_jobs (name) values ('autopilot') on conflict (name) do nothing;

create table if not exists public.demo_autopilot_scheduler_tokens (
  singleton boolean primary key default true check (singleton),
  token uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now()
);
insert into public.demo_autopilot_scheduler_tokens (singleton) values (true) on conflict (singleton) do nothing;

create table if not exists public.demo_autopilot_state (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.demo_autopilot_signals (
  signal_key text primary key,
  ticker text not null,
  event_ticker text not null,
  series_ticker text not null,
  topic text not null check (topic in ('gas','elections','culture','crypto','golf')),
  bar_end_at timestamptz not null,
  detected_at timestamptz not null default now(),
  from_price numeric(8,4) not null,
  to_price numeric(8,4) not null,
  delta numeric(8,4) not null check (abs(delta) >= 0.1000),
  status text not null check (status in ('observed','eligible','rejected','reserved','executed','expired')),
  model jsonb not null default '{}'::jsonb,
  rejection jsonb,
  source_urls text[] not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists demo_autopilot_signals_recent_idx on public.demo_autopilot_signals (detected_at desc);

create table if not exists public.demo_autopilot_orders (
  id bigint generated always as identity primary key,
  client_order_id text not null unique check (client_order_id ~ '^z902-[a-z0-9-]+$'),
  signal_key text not null unique references public.demo_autopilot_signals(signal_key),
  run_id uuid not null,
  ticker text not null,
  event_ticker text not null unique,
  topic text not null check (topic in ('gas','elections','culture','crypto','golf')),
  side text not null check (side in ('yes','no')),
  status text not null check (status in ('submitting','accepted','rejected','reconcile_required','executed','partially_filled','canceled','settled')),
  yes_price numeric(8,4) not null,
  side_price numeric(8,4) not null check (side_price > 0.02 and side_price < 0.98),
  cost_reserve numeric(10,4) not null check (cost_reserve > 0 and cost_reserve <= 1),
  request_payload jsonb not null,
  response_payload jsonb,
  evidence jsonb not null default '{}'::jsonb,
  order_id text,
  fill_count numeric(12,2),
  gross_cost numeric(16,6),
  fee_cost numeric(16,6),
  average_fill_price numeric(10,6),
  balance_before numeric(20,4),
  balance_after numeric(20,4),
  observed_cash_delta numeric(20,6),
  cash_reconciliation_diff numeric(20,6),
  reconciliation_complete boolean not null default false,
  market_result text check (market_result in ('yes','no')),
  payout numeric(16,6),
  realized_pnl numeric(16,6),
  source_urls text[] not null default '{}',
  submitted_at timestamptz,
  reconciled_at timestamptz,
  settled_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists demo_autopilot_orders_created_idx on public.demo_autopilot_orders (created_at desc);
create index if not exists demo_autopilot_orders_open_idx on public.demo_autopilot_orders (status) where market_result is null;

create table if not exists public.demo_autopilot_paper_trades (
  id bigint generated always as identity primary key,
  signal_key text not null references public.demo_autopilot_signals(signal_key),
  arm text not null check (arm in ('h1a_filtered_fade','unfiltered_fade','unfiltered_momentum')),
  ticker text not null,
  event_ticker text not null,
  topic text not null check (topic in ('gas','elections','culture','crypto','golf')),
  side text not null check (side in ('yes','no')),
  contracts numeric(12,2) not null default 1 check (contracts = 1),
  bar_end_at timestamptz not null,
  entry_price numeric(8,4) not null check (entry_price > 0.02 and entry_price < 0.98),
  entry_fee numeric(10,4) not null check (entry_fee >= 0),
  cost numeric(10,4) not null,
  delta numeric(8,4) not null,
  spread numeric(8,4) not null,
  net_edge numeric(8,4),
  model_prob_yes numeric(8,4),
  status text not null default 'open' check (status in ('open','settled')),
  market_result text check (market_result in ('yes','no')),
  payout numeric(16,6),
  net_pnl numeric(16,6),
  source_urls text[] not null default '{}',
  opened_at timestamptz not null default now(),
  settled_at timestamptz,
  unique (signal_key, arm),
  unique (event_ticker, arm)
);
create index if not exists demo_autopilot_paper_open_idx on public.demo_autopilot_paper_trades (status, ticker) where status = 'open';

do $$
declare t text;
begin
  foreach t in array array[
    'demo_autopilot_control','demo_autopilot_jobs','demo_autopilot_scheduler_tokens','demo_autopilot_state',
    'demo_autopilot_signals','demo_autopilot_orders','demo_autopilot_paper_trades'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
grant usage, select on sequence public.demo_autopilot_orders_id_seq to service_role;
grant usage, select on sequence public.demo_autopilot_paper_trades_id_seq to service_role;

create or replace function public.demo_autopilot_claim_job(p_ttl_seconds integer, p_owner uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare claimed boolean;
begin
  if p_ttl_seconds < 15 or p_ttl_seconds > 300 or p_owner is null then raise exception 'invalid lease arguments'; end if;
  update public.demo_autopilot_jobs
     set lease_until = now() + make_interval(secs => p_ttl_seconds), lease_token = p_owner,
         last_started_at = now(), run_count = run_count + 1
   where name = 'autopilot' and lease_until <= now()
  returning true into claimed;
  return coalesce(claimed, false);
end;
$$;

create or replace function public.demo_autopilot_finish_job(p_duration_ms integer, p_error text, p_metadata jsonb, p_owner uuid)
returns void language sql security definer set search_path = '' as $$
  update public.demo_autopilot_jobs
     set lease_until = 'epoch', lease_token = null, last_duration_ms = p_duration_ms,
         last_error = p_error, last_success_at = case when p_error is null then now() else last_success_at end,
         metadata = coalesce(p_metadata, '{}'::jsonb)
   where name = 'autopilot' and lease_token = p_owner;
$$;

create or replace function public.demo_autopilot_reserve_order(
  p_owner uuid, p_run_id uuid, p_signal_key text, p_client_order_id text,
  p_ticker text, p_event_ticker text, p_topic text, p_side text,
  p_yes_price numeric, p_side_price numeric, p_cost_reserve numeric,
  p_payload jsonb, p_model jsonb, p_sources text[]
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.demo_autopilot_control%rowtype;
  s public.demo_autopilot_signals%rowtype;
  leased boolean;
  attempts_today integer;
  attempts_total bigint;
  open_positions integer;
  reserved_today numeric;
  reserved_total numeric;
  realized_today numeric;
  realized_total numeric;
  new_id bigint;
begin
  -- Serializes every risk decision across concurrent Edge isolates.
  perform pg_advisory_xact_lock(90276244::bigint);
  select * into c from public.demo_autopilot_control where singleton;
  if not found or not c.execute_enabled or c.kill_switch or c.preregistration_commit !~ '^[0-9a-f]{40}$'
     or c.preregistration_sha256 <> '586b343547e38555ae374112dc8344019acfa1280f6be3ab6c061b27b86bc572'
     or now() >= c.pilot_ends_at then
    return jsonb_build_object('reserved', false, 'reason', 'execution_locked_or_ended');
  end if;
  select lease_until > now() + interval '5 seconds' and lease_token = p_owner into leased
    from public.demo_autopilot_jobs where name = 'autopilot';
  if not coalesce(leased, false) or p_run_id is null then
    return jsonb_build_object('reserved', false, 'reason', 'invalid_or_expiring_lease');
  end if;
  if exists (select 1 from public.demo_autopilot_orders where status in ('submitting','reconcile_required','accepted','resting')) then
    return jsonb_build_object('reserved', false, 'reason', 'uncertain_or_open_order_halt');
  end if;
  select * into s from public.demo_autopilot_signals where signal_key = p_signal_key;
  if not found or s.status <> 'eligible' or s.ticker <> p_ticker or s.event_ticker <> p_event_ticker or s.topic <> p_topic
     or s.bar_end_at > now() or s.bar_end_at < now() - interval '20 minutes'
     or abs(s.delta) < 0.1 or coalesce((s.model->>'netEdge')::numeric, -1) < 0.03
     or coalesce((s.model->>'spread')::numeric, 1) > 0.06 then
    return jsonb_build_object('reserved', false, 'reason', 'signal_not_fresh_eligible');
  end if;
  if p_side not in ('yes','no') or p_topic not in ('gas','elections','culture','crypto','golf')
     or p_side_price <= 0.02 or p_side_price >= 0.98 or p_yes_price <= 0 or p_yes_price >= 1
     or p_cost_reserve <= 0 or p_cost_reserve > 1
     or round((case when p_side = 'yes' then p_yes_price else 1 - p_yes_price end)::numeric, 4) <> round(p_side_price::numeric, 4)
     or p_payload->>'ticker' <> p_ticker or p_payload->>'client_order_id' <> p_client_order_id
     or p_payload->>'count' <> '1.00' or p_payload->>'time_in_force' <> 'immediate_or_cancel'
     or p_payload->>'self_trade_prevention_type' <> 'taker_at_cross'
     or p_payload->>'side' <> (case when p_side = 'yes' then 'bid' else 'ask' end)
     or (p_payload->>'price')::numeric <> p_yes_price then
    return jsonb_build_object('reserved', false, 'reason', 'payload_or_price_guard');
  end if;
  select count(*), coalesce(sum(cost_reserve),0) into attempts_today, reserved_today
    from public.demo_autopilot_orders where created_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  select count(*), coalesce(sum(cost_reserve),0),
         coalesce((select sum(realized_pnl) from public.demo_autopilot_orders where realized_pnl is not null),0)
    into attempts_total, reserved_total, realized_total from public.demo_autopilot_orders;
  select coalesce(sum(realized_pnl),0) into realized_today from public.demo_autopilot_orders
    where settled_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  select count(*) into open_positions from public.demo_autopilot_orders
    where fill_count > 0 and market_result is null;
  if attempts_today >= 2 or reserved_today + p_cost_reserve > 2 then return jsonb_build_object('reserved',false,'reason','daily_cap'); end if;
  if attempts_total >= 20 or reserved_total + p_cost_reserve > 20 then return jsonb_build_object('reserved',false,'reason','lifetime_cap'); end if;
  if open_positions >= 3 then return jsonb_build_object('reserved',false,'reason','open_position_cap'); end if;
  if realized_today <= -2 then return jsonb_build_object('reserved',false,'reason','daily_loss_stop'); end if;
  if realized_total <= -10 then return jsonb_build_object('reserved',false,'reason','lifetime_loss_stop'); end if;

  insert into public.demo_autopilot_orders (
    client_order_id, signal_key, run_id, ticker, event_ticker, topic, side, status,
    yes_price, side_price, cost_reserve, request_payload, evidence, source_urls, submitted_at
  ) values (
    p_client_order_id, p_signal_key, p_run_id, p_ticker, p_event_ticker, p_topic, p_side, 'submitting',
    p_yes_price, p_side_price, p_cost_reserve, p_payload, p_model, p_sources, now()
  ) returning id into new_id;
  update public.demo_autopilot_signals set status = 'reserved' where signal_key = p_signal_key;
  return jsonb_build_object('reserved', true, 'id', new_id, 'client_order_id', p_client_order_id);
exception when unique_violation then
  return jsonb_build_object('reserved', false, 'reason', 'duplicate_signal_event_or_client_id');
end;
$$;

create or replace function public.demo_autopilot_invoke()
returns bigint language plpgsql security definer set search_path = '' as $$
declare scheduler_token uuid; request_id bigint;
begin
  select token into scheduler_token from public.demo_autopilot_scheduler_tokens where singleton;
  select net.http_post(
    url := 'https://feaxzaenefobyfiuyyur.supabase.co/functions/v1/demo-autopilot/run',
    headers := jsonb_build_object('Content-Type','application/json','x-autopilot-key',scheduler_token::text),
    body := '{"mode":"auto"}'::jsonb,
    timeout_milliseconds := 120000
  ) into request_id;
  return request_id;
end;
$$;

revoke all on function public.demo_autopilot_claim_job(integer,uuid) from public, anon, authenticated;
revoke all on function public.demo_autopilot_finish_job(integer,text,jsonb,uuid) from public, anon, authenticated;
revoke all on function public.demo_autopilot_reserve_order(uuid,uuid,text,text,text,text,text,text,numeric,numeric,numeric,jsonb,jsonb,text[]) from public, anon, authenticated;
revoke all on function public.demo_autopilot_invoke() from public, anon, authenticated;
grant execute on function public.demo_autopilot_claim_job(integer,uuid) to service_role;
grant execute on function public.demo_autopilot_finish_job(integer,text,jsonb,uuid) to service_role;
grant execute on function public.demo_autopilot_reserve_order(uuid,uuid,text,text,text,text,text,text,numeric,numeric,numeric,jsonb,jsonb,text[]) to service_role;
grant execute on function public.demo_autopilot_invoke() to service_role;

do $schedule$
declare existing_id bigint;
begin
  for existing_id in select jobid from cron.job where jobname = 'demo_autopilot_90276244_60s' loop
    perform cron.unschedule(existing_id);
  end loop;
  perform cron.schedule('demo_autopilot_90276244_60s', '* * * * *', 'select public.demo_autopilot_invoke()');
end $schedule$;
